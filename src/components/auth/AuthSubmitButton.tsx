import React from "react";
import { ArrowRight } from "lucide-react";

export interface AuthSubmitButtonProps {
  isSubmitting: boolean;
  loadingText: string;
  defaultText: string;
  variant?: "default" | "minimal";
}

export const AuthSubmitButton: React.FC<AuthSubmitButtonProps> = ({
  isSubmitting,
  loadingText,
  defaultText,
  variant = "default",
}) => {
  if (variant === "minimal") {
    return (
      <button
        type="submit"
        disabled={isSubmitting}
        className="w-full h-[52px] px-5 rounded-[11px] bg-[#155DFC] hover:bg-[#0E4CE0] active:bg-[#0C42C2] text-white font-semibold text-[15.5px] transition-colors duration-150 flex items-center justify-center gap-2 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC]"
      >
        {isSubmitting ? (
          <>
            <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
            <span>{loadingText}</span>
          </>
        ) : (
          <>
            <span>{defaultText}</span>
            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </>
        )}
      </button>
    );
  }

  return (
    <button
      type="submit"
      disabled={isSubmitting}
      style={{
        background: "linear-gradient(100deg, #1262FF 0%, #0732DC 100%)",
      }}
      className="w-full h-[54px] px-5 rounded-[13px] hover:brightness-105 active:scale-[0.99] text-white font-bold text-[18px] shadow-[0_7px_16px_rgba(21,85,255,0.24)] transition duration-150 flex items-center justify-center gap-2.5 disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0755FF]"
    >
      {isSubmitting ? (
        <>
          <div className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
          <span>{loadingText}</span>
        </>
      ) : (
        <>
          <span>{defaultText}</span>
          <ArrowRight className="w-[22px] h-[22px] shrink-0" aria-hidden="true" />
        </>
      )}
    </button>
  );
};

export default AuthSubmitButton;
