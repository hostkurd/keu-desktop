import { useId, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes, type TextareaHTMLAttributes } from 'react';
import { Icon, type IconName } from './Icon';

type BtnProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'danger' | 'default';
  size?: 'sm' | 'lg';
  icon?: IconName;
  shortcut?: string;
  busy?: boolean;
};

export function Button({ variant = 'default', size, icon, shortcut, busy, children, className = '', type = 'button', disabled, ...rest }: BtnProps) {
  const cls = ['btn', variant !== 'default' ? variant : '', size ?? '', className].filter(Boolean).join(' ');
  return (
    <button type={type} className={cls} disabled={disabled || busy} {...rest}>
      {busy ? <span className="spinner" style={{ width: 14, height: 14 }} /> : icon ? <Icon name={icon} /> : null}
      {children}
      {shortcut && <span className="kbd">{shortcut}</span>}
    </button>
  );
}

type FieldProps = { label?: ReactNode; required?: boolean; error?: string; hint?: string; className?: string; children: (id: string) => ReactNode };

/** A label above a control, with the error or hint under it. */
export function Field({ label, required, error, hint, className = '', children }: FieldProps) {
  const id = useId();
  return (
    <div className={`field ${className}`}>
      {label && (
        <label htmlFor={id}>
          {label}
          {required && <span className="req"> *</span>}
        </label>
      )}
      {children(id)}
      {error ? <span className="err" role="alert">{error}</span> : hint ? <span className="hint">{hint}</span> : null}
    </div>
  );
}

type TextProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange'> & {
  label?: ReactNode; error?: string; hint?: string; ltr?: boolean; onValue?: (value: string) => void; fieldClass?: string;
};

export function TextField({ label, error, hint, required, ltr, onValue, fieldClass, className = '', style, ...rest }: TextProps) {
  return (
    <Field label={label} required={required} error={error} hint={hint} className={fieldClass}>
      {(id) => (
        <input
          id={id}
          className={`input ${error ? 'invalid' : ''} ${className}`}
          dir={ltr ? 'ltr' : undefined}
          spellCheck={ltr ? false : undefined}
          style={style}
          aria-invalid={error ? true : undefined}
          onChange={(e) => onValue?.(e.target.value)}
          {...rest}
        />
      )}
    </Field>
  );
}

type AreaProps = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange'> & { label?: ReactNode; error?: string; onValue?: (v: string) => void; fieldClass?: string };

export function TextArea({ label, error, required, onValue, fieldClass, ...rest }: AreaProps) {
  return (
    <Field label={label} required={required} error={error} className={fieldClass}>
      {(id) => <textarea id={id} className={`input ${error ? 'invalid' : ''}`} onChange={(e) => onValue?.(e.target.value)} {...rest} />}
    </Field>
  );
}

type Option = { value: string; label: string };
type SelectProps = Omit<SelectHTMLAttributes<HTMLSelectElement>, 'onChange'> & {
  label?: ReactNode; error?: string; options: Option[]; placeholder?: string; onValue?: (v: string) => void; fieldClass?: string;
};

export function SelectField({ label, error, required, options, placeholder, onValue, fieldClass, ...rest }: SelectProps) {
  return (
    <Field label={label} required={required} error={error} className={fieldClass}>
      {(id) => (
        <select id={id} className={`input ${error ? 'invalid' : ''}`} onChange={(e) => onValue?.(e.target.value)} {...rest}>
          {placeholder !== undefined && <option value="">{placeholder}</option>}
          {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
      )}
    </Field>
  );
}

export function Checkbox({ label, checked, onValue, disabled }: { label: ReactNode; checked: boolean; onValue: (v: boolean) => void; disabled?: boolean }) {
  return (
    <label className="check">
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onValue(e.target.checked)} />
      {label}
    </label>
  );
}

export function Segmented<T extends string>({ value, options, onValue, label }: { value: T; options: { value: T; label: ReactNode }[]; onValue: (v: T) => void; label?: string }) {
  return (
    <div className="seg" role="radiogroup" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" role="radio" aria-checked={value === o.value} className={value === o.value ? 'on' : ''} onClick={() => onValue(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;

/** A date typed as YYYY-MM-DD (the way the union writes dates), checked when the field loses focus. */
export function DateField({ label, value, onValue, error, required, fieldClass, disabled }: {
  label: ReactNode; value: string; onValue: (v: string) => void; error?: string; required?: boolean; fieldClass?: string; disabled?: boolean;
}) {
  const [bad, setBad] = useState(false);
  const check = (v: string) => {
    if (v === '') return setBad(false);
    const ok = DATE.test(v) && !Number.isNaN(new Date(v + 'T00:00:00Z').getTime()) && new Date(v + 'T00:00:00Z').toISOString().startsWith(v);
    setBad(!ok);
  };
  return (
    <Field label={label} required={required} error={error ?? (bad ? 'YYYY-MM-DD' : undefined)} className={fieldClass}>
      {(id) => (
        <span className="search" style={{ display: 'block' }}>
          <Icon name="calendar" size={16} />
          <input
            id={id}
            className={`input ${error || bad ? 'invalid' : ''}`}
            dir="ltr"
            placeholder="YYYY-MM-DD"
            value={value}
            maxLength={10}
            disabled={disabled}
            onChange={(e) => onValue(e.target.value.replace(/[^\d-]/g, ''))}
            onBlur={(e) => check(e.target.value)}
          />
        </span>
      )}
    </Field>
  );
}

export function SearchBox({ value, onValue, placeholder, width, autoFocus, inputRef, onEnter, scope }: {
  value: string; onValue: (v: string) => void; placeholder?: string; width?: number | string; autoFocus?: boolean; inputRef?: React.Ref<HTMLInputElement>;
  /** Enter in the box. */
  onEnter?: () => void;
  /** A small button at the end of the box that says where the search looks (opens a menu). */
  scope?: { label: string; title?: string; onOpen: (button: HTMLButtonElement) => void };
}) {
  return (
    <div className={`search ${scope ? 'with-scope' : ''}`} style={{ width }}>
      <Icon name="search" />
      <input ref={inputRef} className="input" value={value} placeholder={placeholder} aria-label={placeholder} autoFocus={autoFocus}
        onChange={(e) => onValue(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); } }} />
      {scope && (
        <button type="button" className="search-scope" title={scope.title} aria-haspopup="menu" onClick={(e) => scope.onOpen(e.currentTarget)}>
          {scope.label}<Icon name="chevd" size={12} />
        </button>
      )}
    </div>
  );
}

export function Chip({ tone = 'mute', children, title }: { tone?: 'ok' | 'warn' | 'bad' | 'info' | 'mute' | 'head'; children: ReactNode; title?: string }) {
  return <span className={`chip ${tone}`} title={title}>{children}</span>;
}

/** A form or section still loading its data: a centred spinner and "Loading…" (Khalat, 2026-12-15:
 *  the window opens at once and says it is loading, never a blank or frozen-looking form). */
export function LoadingPanel({ text }: { text: ReactNode }) {
  return (
    <div className="loading-panel" role="status" aria-live="polite">
      <span className="spinner" style={{ width: 32, height: 32, borderWidth: 3 }} />
      <span>{text}</span>
    </div>
  );
}

export function Spinner({ size = 18 }: { size?: number }) {
  return <span className="spinner" style={{ width: size, height: size }} role="status" />;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="empty">{children}</div>;
}
