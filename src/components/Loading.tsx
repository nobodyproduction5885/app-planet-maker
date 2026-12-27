"use client";

type LoadingSpinnerProps = {
  size?: "small" | "medium" | "large";
  message?: string;
};

export function LoadingSpinner({ size = "medium", message = "Loading..." }: LoadingSpinnerProps) {
  return (
    <div className={`loading-spinner loading-spinner--${size}`}>
      <div className="loading-spinner-circle" />
      {message && <p className="loading-spinner-message">{message}</p>}
    </div>
  );
}

type LoadingButtonProps = {
  isLoading: boolean;
  loadingText?: string;
  children: React.ReactNode;
} & React.ButtonHTMLAttributes<HTMLButtonElement>;

export function LoadingButton({
  isLoading,
  loadingText = "Loading...",
  children,
  disabled,
  ...props
}: LoadingButtonProps) {
  return (
    <button
      {...props}
      disabled={disabled || isLoading}
      className={`loading-button ${props.className || ""}`}
    >
      {isLoading ? (
        <>
          <LoadingSpinner size="small" />
          <span>{loadingText}</span>
        </>
      ) : (
        children
      )}
    </button>
  );
}
