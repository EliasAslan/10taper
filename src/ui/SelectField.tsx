import type { SelectHTMLAttributes } from 'react'

export interface SelectOption {
  value: string
  label: string
}

export interface SelectFieldProps
  extends Omit<
    SelectHTMLAttributes<HTMLSelectElement>,
    'children' | 'multiple' | 'size' | 'defaultValue'
  > {
  options: readonly SelectOption[]
  variant?: 'default' | 'compact'
}

export function SelectField({
  options,
  value,
  variant = 'default',
  className = '',
  disabled,
  ...rest
}: SelectFieldProps) {
  const selected =
    options.find((option) => option.value === String(value ?? '')) ?? options[0]

  return (
    <div
      className={`select-control is-${variant}${disabled ? ' is-disabled' : ''}${className ? ` ${className}` : ''}`}
    >
      <span className="select-value" aria-hidden="true">
        {selected?.label ?? ''}
      </span>
      <svg
        className="select-chevron"
        width="12"
        height="12"
        viewBox="0 0 12 12"
        aria-hidden="true"
      >
        <path
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          strokeLinejoin="round"
          d="M2.5 4.5 6 8l3.5-3.5"
        />
      </svg>
      <select value={value} disabled={disabled} {...rest}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </div>
  )
}
