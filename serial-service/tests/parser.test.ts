import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { TorqueFrameParser } from '../src/parser';

const CAPTURE_PATH = path.resolve(__dirname, '../fixtures/captura_serial_01.bin');

describe('TorqueFrameParser', () => {
  it('parsea una trama completa real (2590)', () => {
    const parser = new TorqueFrameParser();
    const frame = Buffer.from([0x02, 0x91, 0x42, 0x20, 0x32, 0x35, 0x39, 0x30, 0x0d]);

    const res = parser.push(frame);
    expect(res.invalidFrames).toHaveLength(0);
    expect(res.frames).toHaveLength(1);
    expect(res.frames[0].rawValue).toBe('2590');
    expect(res.frames[0].numericRawValue).toBe(2590);
    expect(res.frames[0].rawHex).toBe('02914220323539300d');
    expect(parser.getPendingBytesCount()).toBe(0);
  });

  it('parsea todas las tramas consecutivas del archivo real captura_serial_01.bin', () => {
    const parser = new TorqueFrameParser();
    const rawCapture = fs.readFileSync(CAPTURE_PATH);

    const res = parser.push(rawCapture);
    expect(res.invalidFrames).toHaveLength(0);
    expect(res.frames.map((f) => f.rawValue)).toEqual(['2590', '2609', '2652']);
    expect(parser.getPendingBytesCount()).toBe(0);
  });

  it('reconstruye una trama dividida en múltiples buffers (incluso byte a byte)', () => {
    const parser = new TorqueFrameParser();
    const full = Buffer.from('02914220323630390d', 'hex');

    const collected: string[] = [];
    for (let i = 0; i < full.length; i++) {
      const res = parser.push(full.subarray(i, i + 1));
      expect(res.invalidFrames).toHaveLength(0);
      for (const f of res.frames) {
        collected.push(f.rawValue);
      }
    }

    expect(collected).toEqual(['2609']);
    expect(parser.getPendingBytesCount()).toBe(0);
  });

  it('retiene una trama incompleta sin emitir lectura hasta que llegue CR (0D)', () => {
    const parser = new TorqueFrameParser();
    const part1 = Buffer.from([0x02, 0x91, 0x42, 0x20, 0x32, 0x36]);
    const part2 = Buffer.from([0x35, 0x32, 0x0d]);

    const res1 = parser.push(part1);
    expect(res1.frames).toHaveLength(0);
    expect(res1.invalidFrames).toHaveLength(0);
    expect(parser.getPendingBytesCount()).toBe(part1.length);

    const res2 = parser.push(part2);
    expect(res2.frames).toHaveLength(1);
    expect(res2.frames[0].rawValue).toBe('2652');
    expect(parser.getPendingBytesCount()).toBe(0);
  });

  it('rechaza una trama con prefijo incorrecto', () => {
    const parser = new TorqueFrameParser();
    const badPrefix = Buffer.from([0x02, 0x99, 0x42, 0x20, 0x32, 0x35, 0x39, 0x30, 0x0d]);

    const res = parser.push(badPrefix);
    expect(res.frames).toHaveLength(0);
    expect(res.invalidFrames).toHaveLength(1);
    expect(res.invalidFrames[0].reason).toBe('invalid_frame_prefix');
  });

  it('rechaza una trama sin valor numérico', () => {
    const parser = new TorqueFrameParser();
    const emptyVal = Buffer.from([0x02, 0x91, 0x42, 0x20, 0x0d]);

    const res = parser.push(emptyVal);
    expect(res.frames).toHaveLength(0);
    expect(res.invalidFrames).toHaveLength(1);
    expect(res.invalidFrames[0].reason).toBe('frame_too_short_or_missing_value');
  });

  it('rechaza una trama con caracteres no permitidos en el valor', () => {
    const parser = new TorqueFrameParser();
    const nonNumeric = Buffer.from([0x02, 0x91, 0x42, 0x20, 0x32, 0x41, 0x39, 0x30, 0x0d]); // "2A90"

    const res = parser.push(nonNumeric);
    expect(res.frames).toHaveLength(0);
    expect(res.invalidFrames).toHaveLength(1);
    expect(res.invalidFrames[0].reason).toBe('non_numeric_ascii_payload');
  });

  it('rechaza una trama con terminador incorrecto (ej. LF en lugar de CR) cuando llega una nueva trama', () => {
    const parser = new TorqueFrameParser();
    const wrongTermThenValid = Buffer.concat([
      Buffer.from([0x02, 0x91, 0x42, 0x20, 0x32, 0x35, 0x39, 0x30, 0x0a]),
      Buffer.from([0x02, 0x91, 0x42, 0x20, 0x32, 0x36, 0x35, 0x32, 0x0d]),
    ]);

    const res = parser.push(wrongTermThenValid);
    expect(res.frames).toHaveLength(1);
    expect(res.frames[0].rawValue).toBe('2652');
    expect(res.invalidFrames).toHaveLength(1);
    expect(res.invalidFrames[0].reason).toBe('incomplete_frame_before_next_start_marker');
  });

  it('descarta bytes residuales previos a una trama válida sin contaminar la lectura', () => {
    const parser = new TorqueFrameParser();
    const garbagePlusValid = Buffer.concat([
      Buffer.from([0xff, 0xaa, 0x55, 0x31, 0x32]),
      Buffer.from([0x02, 0x91, 0x42, 0x20, 0x32, 0x35, 0x39, 0x30, 0x0d]),
    ]);

    const res = parser.push(garbagePlusValid);
    expect(res.frames).toHaveLength(1);
    expect(res.frames[0].rawValue).toBe('2590');
    expect(res.invalidFrames).toHaveLength(1);
    expect(res.invalidFrames[0].reason).toBe('unexpected_bytes_before_start_marker');
  });

  it('no descarta dos lecturas consecutivas legítimas con el mismo valor numérico', () => {
    const parser = new TorqueFrameParser();
    const frame = Buffer.from([0x02, 0x91, 0x42, 0x20, 0x32, 0x35, 0x39, 0x30, 0x0d]);

    const res = parser.push(Buffer.concat([frame, frame]));
    expect(res.frames).toHaveLength(2);
    expect(res.frames[0].rawValue).toBe('2590');
    expect(res.frames[1].rawValue).toBe('2590');
    expect(res.frames[0].frameId).not.toBe(res.frames[1].frameId);
  });

  it('conserva la última trama válida tras un desbordamiento del buffer', () => {
    const parser = new TorqueFrameParser();
    const frame = Buffer.from('02914220323539300d', 'hex');
    const overflow = Buffer.concat([Buffer.alloc(5000, 0xff), frame]);

    const res = parser.push(overflow);

    expect(res.frames.map((f) => f.rawValue)).toEqual(['2590']);
    expect(res.invalidFrames.some((f) => f.reason === 'buffer_overflow_discarded')).toBe(true);
    expect(parser.getStats().dropped_bytes).toBeGreaterThan(0);
    expect(parser.getPendingBytesCount()).toBe(0);
  });

  it('rechaza tramas con un valor desproporcionadamente largo', () => {
    const parser = new TorqueFrameParser();
    const longFrame = Buffer.concat([
      Buffer.from([0x02, 0x91, 0x42, 0x20]),
      Buffer.from('1'.repeat(100), 'ascii'),
      Buffer.from([0x0d]),
    ]);

    const res = parser.push(longFrame);

    expect(res.frames).toHaveLength(0);
    expect(res.invalidFrames[0].reason).toBe('frame_too_long');
  });
});
