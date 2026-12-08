import { describe, it, expect } from 'vitest';
import { normalizeMeasurement } from '../src/normalizer';
import type { ParsedFrame } from '../src/parser';

function makeFrame(rawValue: string, prefixHex = '02914220'): ParsedFrame {
  return {
    frameId: 'test-frame-id',
    prefixHex,
    rawValue,
    numericRawValue: Number(rawValue),
    rawHex: `${prefixHex}${Buffer.from(rawValue, 'ascii').toString('hex')}0d`,
    receivedAt: '2026-11-28T10:00:00.000Z',
  };
}

describe('normalizeMeasurement', () => {
  it('convierte los 3 valores reales observados con factor 0.1 conservando precisión exacta', () => {
    const opts = {
      scaleFactor: 0.1,
      scaleFactorValidationId: 'VALID-LAB-2026-11-29',
      scaleFactorProvisional: false,
      unit: 'N·m',
      deviceId: 'torque_comparator',
      source: 'simulator' as const,
    };

    const m1 = normalizeMeasurement(makeFrame('2590'), opts);
    const m2 = normalizeMeasurement(makeFrame('2609'), opts);
    const m3 = normalizeMeasurement(makeFrame('2652'), opts);

    expect(m1.measured_value).toBe(259);
    expect(m2.measured_value).toBe(260.9);
    expect(m3.measured_value).toBe(265.2);

    expect(m2.raw_value).toBe('2609');
    expect(m2.scale_factor).toBe(0.1);
    expect(m2.unit).toBe('N·m');
    expect(m2.reading_id).toBe('test-frame-id');
    expect(m2.scale_factor_validation_id).toBe('VALID-LAB-2026-11-29');
    expect(m2.scale_factor_provisional).toBe(false);
  });

  it('soporta factores de escala configurables distintos', () => {
    const m = normalizeMeasurement(makeFrame('1234'), {
      scaleFactor: 0.01,
      scaleFactorValidationId: 'VALID-LAB-2026-11-29',
      scaleFactorProvisional: true,
      unit: 'N·m',
      deviceId: 'torque_comparator',
      source: 'serial_port',
    });
    expect(m.measured_value).toBe(12.34);
    expect(m.scale_factor).toBe(0.01);
  });

  it('aplica factor por prefijo cuando el modo del equipo cambia la escala', () => {
    const m = normalizeMeasurement(makeFrame('28540', '0292d0'), {
      scaleFactor: 0.1,
      scaleFactorValidationId: 'VAL-FACTOR-2026-11-29-01',
      scaleFactorProvisional: false,
      unit: 'N·m',
      deviceId: 'torque_comparator',
      source: 'serial_port',
      frameProfiles: {
        '0292d0': {
          scaleFactor: 0.01,
          scaleFactorValidationId: 'PROVISIONAL-COM3-0292D0-2026-12-08',
          scaleFactorProvisional: true,
        },
      },
    });

    expect(m.measured_value).toBe(285.4);
    expect(m.scale_factor).toBe(0.01);
    expect(m.scale_factor_validation_id).toBe('PROVISIONAL-COM3-0292D0-2026-12-08');
    expect(m.scale_factor_provisional).toBe(true);
    expect(m.frame_prefix_hex).toBe('0292d0');
  });

  it('lanza error si el factor de escala es inválido', () => {
    expect(() =>
      normalizeMeasurement(makeFrame('2590'), {
        scaleFactor: 0,
        scaleFactorValidationId: 'VALID-LAB-2026-11-29',
        scaleFactorProvisional: false,
        unit: 'N·m',
        deviceId: 'torque_comparator',
        source: 'serial_port',
      })
    ).toThrow();
  });
});
