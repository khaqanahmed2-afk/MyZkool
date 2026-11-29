import React from "react";
import { Link, useNavigate } from "react-router-dom";
import { MyZkoolLogo } from "../common/MyZkoolLogo";
import { OnboardingProgress } from "./OnboardingProgress";
import { useAuth } from "../../hooks/useAuth";
import { LogOut, HelpCircle, ShieldCheck, ArrowLeft } from "lucide-react";

interface OnboardingLayoutProps {
  currentStepNumber: number;
  completedStepNumbers?: number[];
  title: string;
  subtitle: string;
  children: React.ReactNode;
  maxWidth?: string;
  showCardWrapper?: boolean;
  onSaveAndExit?: () => Promise<void> | void;
  isSavingAndExiting?: boolean;
  isNewSchoolMode?: boolean;
}

const EMPTY_COMPLETED_STEP_NUMBERS: number[] = [];

export const OnboardingLayout: React.FC<OnboardingLayoutProps> = ({
  currentStepNumber,
  completedStepNumbers = EMPTY_COMPLETED_STEP_NUMBERS,
  title,
  subtitle,
  children,
  maxWidth,
  showCardWrapper = true,
  onSaveAndExit,
  isSavingAndExiting = false,
  isNewSchoolMode = false,
}) => {
  const { user, profile, signOut } = useAuth();
  const navigate = useNavigate();
  const returnToDashboard = isNewSchoolMode || Boolean(profile?.onboarding_completed);

  const handleSignOut = async () => {
    if (onSaveAndExit) {
      await onSaveAndExit();
    } else if (returnToDashboard) {
      navigate("/admin");
    } else {
      await signOut();
      navigate("/login");
    }
  };

  return (
    <div className="min-h-screen bg-[#F8FAFC] flex flex-col justify-between text-[#141A2E]">
      {/* Top Navbar */}
      <header className="w-full bg-white border-b border-[#E6EAF3] sticky top-0 z-30">
        <div className="max-w-5xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between">
          <Link
            to="/"
            className="flex items-center gap-2 hover:opacity-90 transition-opacity"
            title="MyZkool Home"
          >
            <MyZkoolLogo size={32} showText={true} />
          </Link>

          {/* User Account / Exit */}
          <div className="flex items-center gap-3 sm:gap-4">
            <div className="hidden sm:flex flex-col text-right">
              <span className="text-xs font-semibold text-[#141A2E] leading-tight">
                {profile?.full_name || "School Administrator"}
              </span>
              <span className="text-[11px] text-[#5B6478] leading-tight truncate max-w-[180px]">
                {user?.email || ""}
              </span>
            </div>

            {returnToDashboard && onSaveAndExit && (
              <Link
                to="/admin"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#5B6478] hover:text-[#141A2E] hover:bg-[#F1F5F9] rounded-lg transition-colors border border-transparent hover:border-[#E2E8F0]"
                title="Return to Admin Dashboard without signing out"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Back to Dashboard</span>
              </Link>
            )}

            <button
              onClick={handleSignOut}
              disabled={isSavingAndExiting}
              id="onboarding-signout-btn"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#5B6478] hover:text-[#141A2E] hover:bg-[#F1F5F9] rounded-lg transition-colors border border-transparent hover:border-[#E2E8F0] cursor-pointer disabled:opacity-50"
              title={returnToDashboard ? "Save progress and return to Admin Dashboard" : "Save progress and log out"}
            >
              {isSavingAndExiting ? (
                <div className="w-3.5 h-3.5 border-2 border-[#2158E0] border-t-transparent rounded-full animate-spin" />
              ) : returnToDashboard ? (
                <ArrowLeft className="w-3.5 h-3.5" />
              ) : (
                <LogOut className="w-3.5 h-3.5" />
              )}
              <span className="hidden sm:inline">
                {isSavingAndExiting
                  ? "Saving..."
                  : returnToDashboard
                  ? onSaveAndExit
                    ? "Save & Return"
                    : "Back to Dashboard"
                  : "Save & Exit"}
              </span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area */}
      <main className={`flex-1 ${maxWidth || (showCardWrapper ? "max-w-4xl" : "max-w-5xl")} w-full mx-auto px-4 sm:px-6 py-6 sm:py-8`}>
        {/* Onboarding Stepper Header */}
        <div className="mb-6">
          <OnboardingProgress
            currentStepNumber={currentStepNumber}
            completedStepNumbers={completedStepNumbers}
          />
        </div>

        {showCardWrapper ? (
          /* Form Card Wrapper */
          <div className="bg-white rounded-2xl border border-[#E6EAF3] shadow-sm p-5 sm:p-8">
            <div className="mb-6 border-b border-[#F1F5F9] pb-4">
              <h1 className="text-xl sm:text-2xl font-bold font-heading text-[#141A2E]">
                {title}
              </h1>
              <p className="text-sm text-[#5B6478] mt-1">
                {subtitle}
              </p>
            </div>

            {children}
          </div>
        ) : (
          /* Custom Section Cards Layout */
          <div>
            {(title || subtitle) && (
              <div className="mb-6">
                <h1 className="text-xl sm:text-2xl font-bold font-heading text-[#141A2E]">
                  {title}
                </h1>
                {subtitle && (
                  <p className="text-sm text-[#5B6478] mt-1">
                    {subtitle}
                  </p>
                )}
              </div>
            )}
            {children}
          </div>
        )}
      </main>

      {/* Footer Support & Legal Notice */}
      <footer className="w-full py-4 text-center text-xs text-[#5B6478] border-t border-[#E6EAF3] bg-white">
        <div className="max-w-5xl mx-auto px-4 flex flex-col sm:flex-row items-center justify-between gap-2">
          <div className="flex flex-wrap items-center justify-center sm:justify-start gap-x-3 gap-y-1 text-[#5B6478]">
            <span className="inline-flex items-center gap-1.5 font-medium text-[#141A2E]">
              <ShieldCheck className="w-4 h-4 text-[#2158E0]" aria-hidden="true" />
              <span>MyZkool • Sole Proprietor: Zuber Ahmad</span>
            </span>
            <span className="hidden sm:inline">•</span>
            <Link to="/privacy-policy" target="_blank" rel="noopener noreferrer" className="hover:text-[#2158E0] hover:underline">
              Privacy
            </Link>
            <Link to="/terms-of-service" target="_blank" rel="noopener noreferrer" className="hover:text-[#2158E0] hover:underline">
              Terms
            </Link>
            <Link to="/refund-policy" target="_blank" rel="noopener noreferrer" className="hover:text-[#2158E0] hover:underline">
              Refunds
            </Link>
            <Link to="/grievance-officer" target="_blank" rel="noopener noreferrer" className="hover:text-[#2158E0] hover:underline">
              Grievance
            </Link>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="inline-flex items-center gap-1 text-[#5B6478]">
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" /> Support:
            </span>
            <a
              href="mailto:myzkool.official@gmail.com"
              className="text-[#2158E0] hover:underline font-medium"
            >
              myzkool.official@gmail.com
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
