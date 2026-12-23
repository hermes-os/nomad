import classNames from "classnames";
import { InputHTMLAttributes } from "react";

export interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  name: string;
  /** Visible label. When empty, the placeholder (or an aria-label prop) names the field. */
  label: string;
  helpText?: string;
  className?: string;
  labelClassName?: string;
  inputClassName?: string;
  containerClassName?: string;
  leftIcon?: React.ReactNode;
  error?: boolean;
  required?: boolean;
}

const Input: React.FC<InputProps> = ({
  className,
  label,
  name,
  helpText,
  labelClassName,
  inputClassName,
  containerClassName,
  leftIcon,
  error,
  required,
  ...props
}) => {
  const helpId = helpText ? `${name}-help` : undefined;
  // A caller's own description (an error, a preview) is added to the help text, not put in its
  // place. Each id is named once, also when the caller lists the help text's id itself.
  const describedBy =
    [...new Set([helpId, ...(props["aria-describedby"] ?? "").split(/\s+/)].filter(Boolean))].join(" ") ||
    undefined;

  return (
    <div className={classNames(className)}>
      {label && (
        <label
          htmlFor={name}
          className={classNames("block text-base/6 font-medium text-text-primary", labelClassName)}
        >
          {label}
          {required && <span aria-hidden="true">*</span>}
        </label>
      )}
      {helpText && <p id={helpId} className="mt-1 text-sm text-text-muted">{helpText}</p>}
      <div className={classNames("mt-1.5", containerClassName)}>
        <div className="relative">
          {leftIcon && (
            <div className="absolute left-3 top-1/2 transform -translate-y-1/2">
              {leftIcon}
            </div>
          )}
          <input
            id={name}
            name={name}
            placeholder={props.placeholder || label}
            aria-label={label ? undefined : props.placeholder}
            aria-invalid={error || undefined}
            aria-required={required || undefined}
            required={required}
            className={classNames(
              inputClassName,
              "block w-full rounded-md bg-surface px-3 py-2 text-base text-ink border border-line-strong placeholder:text-ink-3 focus:outline focus:outline-2 focus:-outline-offset-2 focus:outline-focus-ring sm:text-sm/6 disabled:bg-disabled-bg disabled:text-disabled-ink",
              leftIcon ? "pl-10" : "pl-3",
              error ? "!border-danger-fg focus:outline-danger-fg !bg-danger-bg" : ""
            )}
            {...props}
            aria-describedby={describedBy}
          />
        </div>
      </div>
    </div>
  );
};

export default Input;
