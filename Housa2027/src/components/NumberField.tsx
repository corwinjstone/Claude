'use client';
import { useEffect, useState } from 'react';
import { InputAdornment, TextField, type SxProps, type Theme } from '@mui/material';

type Unit = 'money' | 'percent';
const format = (v: number, unit: Unit) => (unit === 'money' ? Math.round(v).toLocaleString('en-US') : String(Number(v.toFixed(2))));
const parse = (raw: string, unit: Unit) => {
  const cleaned = unit === 'money' ? raw.replace(/[^0-9]/g, '') : raw.replace(/[^0-9.]/g, '');
  if (cleaned === '' || cleaned === '.') return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
};

/**
 * A number you can type, paired with a slider. While you type, your text is left alone (so "1." or "1,2" are fine);
 * every valid number updates the value right away, and the text is tidied when you leave the field.
 */
export function NumberField({ label, value, onChange, unit, min = 0, max = Number.MAX_SAFE_INTEGER, helperText, sx, id, inline, disabled }: {
  label: string; value: number; onChange: (v: number) => void; unit: Unit; min?: number; max?: number;
  helperText?: React.ReactNode; sx?: SxProps<Theme>; id?: string;
  /** A small value box with no visible label (the label is read by screen readers). For use beside a visible heading. */
  inline?: boolean;
  disabled?: boolean;
}) {
  const [text, setText] = useState(format(value, unit));
  const [editing, setEditing] = useState(false);
  useEffect(() => { if (!editing) setText(format(value, unit)); }, [value, unit, editing]);

  return (
    <TextField
      id={id}
      label={inline ? undefined : label}
      size={inline ? 'small' : 'medium'}
      fullWidth={!inline}
      disabled={disabled}
      value={text}
      sx={sx}
      helperText={helperText}
      onFocus={() => setEditing(true)}
      onBlur={() => { setEditing(false); setText(format(value, unit)); }}
      onChange={(e) => {
        setText(e.target.value);
        const n = parse(e.target.value, unit);
        if (n != null) onChange(Math.min(max, Math.max(min, n)));
      }}
      slotProps={{
        input: unit === 'money'
          ? { startAdornment: <InputAdornment position="start">$</InputAdornment> }
          : { endAdornment: <InputAdornment position="end">%</InputAdornment> },
        htmlInput: { inputMode: unit === 'money' ? 'numeric' : 'decimal', ...(inline && { 'aria-label': label, style: { textAlign: 'right' as const, fontWeight: 800, fontSize: '1.125rem' } }) },
      }}
    />
  );
}
