import React, { useState, useEffect } from "react";
import { Link, useNavigate, useSearchParams, Navigate } from "react-router-dom";
import { useAuth } from "../../hooks/useAuth";
import { LoginShowcasePanel } from "../../components/auth/LoginShowcasePanel";
import { GoogleAuthButton } from "../../components/auth/GoogleAuthButton";
import { AuthSubmitButton } from "../../components/auth/AuthSubmitButton";
import { MyZkoolLogo } from "../../components/common/MyZkoolLogo";
import {
  Mail,
  Lock,
  Eye,
  EyeOff,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  School,
} from "lucide-react";
import { usePageMetadata } from "../../hooks/usePageMetadata";

const REMEMBER_ME_STORAGE_KEY = "myzkool_remembered_login_email";

function SchoolRegistrationBanner() {
  return (
    <div className="mt-6 rounded-[12px] bg-[#E8F0FE] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-center gap-3 min-w-0">
        <div className="w-9 h-9 rounded-[10px] bg-white/80 flex items-center justify-center shrink-0">
          <School className="w-5 h-5 text-[#155DFC]" aria-hidden="true" />
        </div>
        <div className="min-w-0">
          <p className="text-[14px] font-semibold font-heading text-[#0B1B3F] leading-tight">
            New to MyZkool?
          </p>
          <p className="text-[13px] text-[#475569] mt-0.5 leading-snug">
            Get your school set up in minutes.
          </p>
        </div>
      </div>

      <Link
        to="/register"
        className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-[10px] bg-white border border-[#155DFC]/35 text-[#155DFC] hover:bg-[#155DFC]/5 text-[13px] font-semibold transition-colors whitespace-nowrap shrink-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC]"
      >
        <span>Register your school</span>
        <ArrowRight className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      </Link>
    </div>
  );
}

export default function Login() {
  usePageMetadata({
    title: "School Management Software Sign In, School ERP in India | MyZkool",
    description:
      "Access your Online School Management System and School Administration Software. Secure sign in for school principals, administrators, teachers, and staff.",
    canonical: "https://myzkool.in/login",
    structuredData: {
      "@context": "https://schema.org",
      "@type": "WebPage",
      name: "MyZkool School Portal Sign In",
      description:
        "Secure sign in portal for MyZkool School Management Software and School ERP in India.",
      url: "https://myzkool.in/login",
      isPartOf: {
        "@type": "WebSite",
        name: "MyZkool",
        url: "https://myzkool.in",
      },
      breadcrumb: {
        "@type": "BreadcrumbList",
        itemListElement: [
          {
            "@type": "ListItem",
            position: 1,
            name: "Home",
            item: "https://myzkool.in/",
          },
          {
            "@type": "ListItem",
            position: 2,
            name: "Sign In",
            item: "https://myzkool.in/login",
          },
        ],
      },
    },
  });

  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { signIn, resetPassword, user, school, profile, loading: authLoading } =
    useAuth();

  const [viewMode, setViewMode] = useState<"login" | "forgot_password">("login");
  const [emailOrUsername, setEmailOrUsername] = useState(() => {
    try {
      return localStorage.getItem(REMEMBER_ME_STORAGE_KEY) || "";
    } catch {
      return "";
    }
  });
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(() => {
    try {
      return localStorage.getItem("myzkool_remember_me") === "true";
    } catch {
      return false;
    }
  });
  const [showPassword, setShowPassword] = useState(false);

  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [resetSentEmail, setResetSentEmail] = useState<string | null>(null);

  const redirectParam = searchParams.get("redirect");
  const explicitRedirect =
    redirectParam && redirectParam.startsWith("/") ? redirectParam : null;

  useEffect(() => {
    const id = "myzkool-caveat-font";
    if (!document.getElementById(id)) {
      const link = document.createElement("link");
      link.id = id;
      link.rel = "stylesheet";
      link.href =
        "https://fonts.googleapis.com/css2?family=Caveat:wght@600;700&display=swap";
      document.head.appendChild(link);
    }

    try {
      const oauthErr = sessionStorage.getItem("myzkool_oauth_error");
      if (oauthErr) {
        setErrorMessage(oauthErr);
        sessionStorage.removeItem("myzkool_oauth_error");
      }
    } catch {
      // Ignore storage access restrictions
    }
  }, []);

  if (!authLoading && user && profile) {
    if (explicitRedirect) {
      return <Navigate to={explicitRedirect} replace />;
    }
    if (profile.role === "super_admin") {
      return <Navigate to="/master-admin/dashboard" replace />;
    }
    if (school?.onboarding_completed || profile.onboarding_completed) {
      return <Navigate to="/admin" replace />;
    }
    const target = profile.current_onboarding_step || "/onboarding/school";
    return <Navigate to={target} replace />;
  }

  if (authLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-[#EFF6FF]">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-2 border-[#155DFC] border-t-transparent rounded-full animate-spin" />
          <span className="text-sm font-medium text-[#64748B]">
            Signing you in...
          </span>
        </div>
      </div>
    );
  }

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setErrorMessage(null);

    const identifier = emailOrUsername.trim();
    if (!identifier) {
      setErrorMessage("Please enter your email address or username.");
      return;
    }

    if (!password) {
      setErrorMessage("Please enter your password.");
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await signIn(identifier, password, rememberMe);

      if (!res.success) {
        setErrorMessage(
          res.error || "Invalid credentials. Please double-check and try again."
        );
        return;
      }

      try {
        if (rememberMe) {
          localStorage.setItem(REMEMBER_ME_STORAGE_KEY, identifier);
        } else {
          localStorage.removeItem(REMEMBER_ME_STORAGE_KEY);
        }
      } catch {
        // Ignore storage write errors
      }

      if (explicitRedirect) {
        navigate(explicitRedirect, { replace: true });
      } else if (res.profile?.role === "super_admin") {
        navigate("/master-admin/dashboard", { replace: true });
      } else if (res.profile?.onboarding_completed) {
        navigate("/admin", { replace: true });
      } else {
        navigate(
          res.profile?.current_onboarding_step || "/onboarding/school",
          { replace: true }
        );
      }
    } catch (err: any) {
      setErrorMessage(
        err?.message || "An unexpected error occurred. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleForgotPasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;

    setErrorMessage(null);

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    const cleanEmail = emailOrUsername.trim();
    if (!cleanEmail || !emailRegex.test(cleanEmail)) {
      setErrorMessage(
        "Please enter a valid school email address to receive password reset instructions."
      );
      return;
    }

    try {
      setIsSubmitting(true);
      const res = await resetPassword(cleanEmail);

      if (!res.success) {
        setErrorMessage(
          res.error || "Failed to send reset instructions. Please try again."
        );
        return;
      }

      setResetSentEmail(cleanEmail);
    } catch (err: any) {
      setErrorMessage(
        err?.message || "An unexpected error occurred. Please try again."
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <main className="min-h-screen w-full bg-[#EFF6FF] text-[#0B1B3F] font-body antialiased flex items-center justify-center p-4 sm:p-6 lg:p-8 overflow-x-hidden selection:bg-blue-100 selection:text-blue-900">
      <div className="w-full max-w-[1320px] bg-white rounded-[28px] shadow-[0_16px_48px_rgba(11,27,63,0.06)] overflow-hidden flex flex-col lg:flex-row">
        {/* Left Branding Panel (47%) */}
        <LoginShowcasePanel />

        {/* Right Authentication Panel (53%) */}
        <div className="w-full lg:w-[53%] bg-white px-5 py-7 sm:px-10 sm:py-10 lg:px-12 xl:px-16 lg:py-10 flex flex-col justify-center">
          {/* Mobile & Tablet Logo */}
          <div className="flex lg:hidden justify-center mb-7">
            <Link
              to="/"
              title="Return to MyZkool Home"
              className="focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC] rounded-lg"
            >
              <MyZkoolLogo
                size={34}
                showText={true}
                textColor="dark"
                textClassName="text-[22px]"
              />
            </Link>
          </div>

          <div className="w-full max-w-[460px] mx-auto">
            {viewMode === "forgot_password" ? (
              <>
                <div className="mb-7 text-center">
                  <h1 className="text-[28px] sm:text-[32px] font-bold font-heading text-[#0B1B3F] tracking-[-0.02em] leading-[1.2]">
                    Reset Password
                  </h1>
                  <p className="text-[15px] text-[#64748B] mt-1.5 leading-relaxed">
                    Enter your school email address to receive reset
                    instructions.
                  </p>
                </div>

                {resetSentEmail ? (
                  <div className="py-2 space-y-5">
                    <div className="w-12 h-12 rounded-xl bg-emerald-50 text-emerald-600 flex items-center justify-center border border-emerald-100">
                      <CheckCircle2 className="w-6 h-6" aria-hidden="true" />
                    </div>
                    <div className="space-y-1.5">
                      <h2 className="text-lg font-bold font-heading text-[#0B1B3F]">
                        Reset Instructions Sent
                      </h2>
                      <p className="text-sm text-[#64748B] leading-relaxed">
                        If an account exists for{" "}
                        <strong className="text-[#0B1B3F] font-semibold">
                          {resetSentEmail}
                        </strong>
                        , we have sent an email with instructions to reset your
                        password.
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setResetSentEmail(null);
                        setViewMode("login");
                      }}
                      className="w-full h-[52px] px-5 rounded-[11px] bg-[#155DFC] hover:bg-[#0E4CE0] active:bg-[#0C42C2] text-white text-[15.5px] font-semibold transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC]"
                    >
                      Return to Sign In
                    </button>
                  </div>
                ) : (
                  <form
                    onSubmit={handleForgotPasswordSubmit}
                    aria-label="Password reset form"
                    className="space-y-4"
                  >
                    {errorMessage && (
                      <div
                        role="alert"
                        aria-live="assertive"
                        className="p-3.5 rounded-[11px] bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700 flex items-start gap-2.5"
                      >
                        <AlertCircle
                          className="w-4 h-4 shrink-0 text-red-600 mt-0.5"
                          aria-hidden="true"
                        />
                        <span className="leading-relaxed font-medium">
                          {errorMessage}
                        </span>
                      </div>
                    )}

                    <div>
                      <label
                        htmlFor="reset-email"
                        className="block text-[14px] font-medium text-[#0B1B3F] mb-1.5"
                      >
                        School Email Address
                      </label>
                      <div className="relative">
                        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#64748B]">
                          <Mail className="w-[18px] h-[18px]" aria-hidden="true" />
                        </div>
                        <input
                          id="reset-email"
                          name="reset-email"
                          type="email"
                          required
                          autoComplete="email"
                          value={emailOrUsername}
                          onChange={(e) => setEmailOrUsername(e.target.value)}
                          placeholder="Enter your school email"
                          disabled={isSubmitting}
                          className="w-full h-[48px] pl-10 pr-4 bg-white border border-[#DCE4EF] rounded-[11px] text-[15px] text-[#0B1B3F] placeholder:text-[#64748B]/70 focus:border-[#155DFC] focus:ring-3 focus:ring-[#155DFC]/12 outline-hidden transition-colors disabled:bg-slate-50 disabled:cursor-not-allowed"
                        />
                      </div>
                    </div>

                    <div className="pt-1">
                      <AuthSubmitButton
                        variant="minimal"
                        isSubmitting={isSubmitting}
                        loadingText="Sending reset instructions..."
                        defaultText="Send Reset Link"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setErrorMessage(null);
                        setViewMode("login");
                      }}
                      className="w-full flex items-center justify-center gap-1.5 text-sm font-medium text-[#64748B] hover:text-[#0B1B3F] transition-colors pt-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC] rounded-lg"
                    >
                      <ArrowLeft className="w-4 h-4" aria-hidden="true" />
                      <span>Return to Sign In</span>
                    </button>
                  </form>
                )}
              </>
            ) : (
              <>
                <div className="mb-7 text-center">
                  <h2 className="text-[30px] sm:text-[34px] font-bold font-heading text-[#0B1B3F] tracking-[-0.02em] leading-[1.2]">
                    Welcome Back
                  </h2>
                  <p className="text-[15px] text-[#64748B] mt-1.5 leading-relaxed">
                    Sign in to your MyZkool account.
                  </p>
                </div>

                <form
                  onSubmit={handleLoginSubmit}
                  aria-label="MyZkool sign in form"
                  className="space-y-4"
                >
                  {errorMessage && (
                    <div
                      role="alert"
                      aria-live="assertive"
                      className="p-3.5 rounded-[11px] bg-red-50 border border-red-200 text-xs sm:text-sm text-red-700 flex items-start gap-2.5"
                    >
                      <AlertCircle
                        className="w-4 h-4 shrink-0 text-red-600 mt-0.5"
                        aria-hidden="true"
                      />
                      <span className="leading-relaxed font-medium">
                        {errorMessage}
                      </span>
                    </div>
                  )}

                  {/* Email or Username */}
                  <div>
                    <label
                      htmlFor="login-email-username"
                      className="block text-[14px] font-medium text-[#0B1B3F] mb-1.5"
                    >
                      Email or Username
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#64748B]">
                        <Mail className="w-[18px] h-[18px]" aria-hidden="true" />
                      </div>
                      <input
                        id="login-email-username"
                        name="username"
                        type="text"
                        required
                        autoComplete="username"
                        aria-required="true"
                        value={emailOrUsername}
                        onChange={(e) => setEmailOrUsername(e.target.value)}
                        placeholder="Enter your email or username"
                        disabled={isSubmitting}
                        className="w-full h-[48px] pl-10 pr-4 bg-white border border-[#DCE4EF] rounded-[11px] text-[15px] text-[#0B1B3F] placeholder:text-[#64748B]/70 focus:border-[#155DFC] focus:ring-3 focus:ring-[#155DFC]/12 outline-hidden transition-colors disabled:bg-slate-50 disabled:cursor-not-allowed"
                      />
                    </div>
                  </div>

                  {/* Password */}
                  <div>
                    <label
                      htmlFor="login-password"
                      className="block text-[14px] font-medium text-[#0B1B3F] mb-1.5"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#64748B]">
                        <Lock className="w-[18px] h-[18px]" aria-hidden="true" />
                      </div>
                      <input
                        id="login-password"
                        name="password"
                        type={showPassword ? "text" : "password"}
                        required
                        autoComplete="current-password"
                        aria-required="true"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        disabled={isSubmitting}
                        className="w-full h-[48px] pl-10 pr-11 bg-white border border-[#DCE4EF] rounded-[11px] text-[15px] text-[#0B1B3F] placeholder:text-[#64748B]/70 focus:border-[#155DFC] focus:ring-3 focus:ring-[#155DFC]/12 outline-hidden transition-colors disabled:bg-slate-50 disabled:cursor-not-allowed"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={
                          showPassword ? "Hide password" : "Show password"
                        }
                        className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#64748B] hover:text-[#0B1B3F] transition-colors cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC] rounded-r-[11px]"
                      >
                        {showPassword ? (
                          <EyeOff className="w-[18px] h-[18px]" aria-hidden="true" />
                        ) : (
                          <Eye className="w-[18px] h-[18px]" aria-hidden="true" />
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Remember Me and Forgot Password */}
                  <div className="flex items-center justify-between pt-0.5">
                    <label
                      htmlFor="remember-me"
                      className="inline-flex items-center gap-2 cursor-pointer select-none"
                    >
                      <input
                        type="checkbox"
                        id="remember-me"
                        name="remember-me"
                        checked={rememberMe}
                        onChange={(e) => setRememberMe(e.target.checked)}
                        disabled={isSubmitting}
                        className="w-4 h-4 rounded-[4px] border-[#DCE4EF] text-[#155DFC] focus:ring-[#155DFC] cursor-pointer"
                      />
                      <span className="text-[14px] text-[#0B1B3F] font-medium">
                        Remember me
                      </span>
                    </label>

                    <button
                      type="button"
                      id="forgot-password-link"
                      onClick={() => {
                        setErrorMessage(null);
                        setViewMode("forgot_password");
                      }}
                      className="text-[14px] font-medium text-[#155DFC] hover:text-[#0E4CE0] cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#155DFC] rounded"
                    >
                      Forgot password?
                    </button>
                  </div>

                  {/* Primary Sign-In & Google Sign-In (16px spacing) */}
                  <div className="space-y-4 pt-1">
                    <AuthSubmitButton
                      variant="minimal"
                      isSubmitting={isSubmitting}
                      loadingText="Signing in..."
                      defaultText="Sign In"
                    />

                    <GoogleAuthButton
                      label="Sign in with Google"
                      disabled={isSubmitting}
                      onError={(err) => setErrorMessage(err)}
                      className="h-[52px] rounded-[11px] border-[#DCE4EF] text-[15.5px] font-medium text-[#0B1B3F] shadow-none hover:bg-slate-50 active:bg-slate-100"
                    />
                  </div>
                </form>

                {/* School Registration Banner */}
                <SchoolRegistrationBanner />
              </>
            )}
          </div>
        </div>
      </div>
    </main>
  );
}
