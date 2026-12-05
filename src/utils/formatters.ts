export const fmt = (n: number | null | undefined, d: number = 4) => n !== null ? n?.toFixed(d) : '-';

/**
 * Parse dates coming from API/UI safely.
 * Date-only strings (YYYY-MM-DD) are parsed as local dates to avoid the UTC
 * midnight shift that moves the date one day back in negative-offset timezones.
 */
export const parseApiDate = (value: string | null | undefined): Date | null => {
    if (!value) return null;
    const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(value);
    const d = dateOnly ? new Date(`${value}T00:00:00`) : new Date(value);
    return Number.isNaN(d.getTime()) ? null : d;
};

export const fmtDate = (
    s: string | null | undefined,
    locale = 'es-VE',
    options: Intl.DateTimeFormatOptions = {
        day: "2-digit",
        month: "2-digit",
        year: "numeric"
    },
) => {
    if (!s) return '-';
    try {
        const d = parseApiDate(s);
        if (!d) return '-';
        return d.toLocaleDateString(locale, options);
    } catch (err) {
        console.error("Error formateando fecha", s, err);
        return '-';
    }
};

export const formatHash = (h: string) => h.length === 64 ? h.slice(0, 32) + '\n' + h.slice(32) : h;