import React, {
  createContext,
  useContext,
  useEffect,
  useState,
  useMemo,
  useCallback,
  useRef,
} from "react";
import type { User, Session, AuthError } from "@supabase/supabase-js";
import { supabase, isSupabaseConfigured } from "../lib/supabase";
import type { UserRole, UserProfile, AuthActionResult } from "../types/auth";
import type { School } from "../types/school";
import {
  getSchoolForCurrentUser,
  getAuthorizedSchoolsForUser,
  clearTenantLocalCaches,
} from "../services/schoolService";
import { getCurrentAcademicYear } from "../services/academicService";
import type { AcademicYear } from "../types/academic";

interface AuthContextType {
  user: User | null;
  session: Session | null;
  profile: UserProfile | null;
  role: UserRole | null;
  schoolId: string | null;
  school: School | null;
  loading: boolean;
  isAuthenticated: boolean;
  availableSchools: School[];
  currentAcademicYear: AcademicYear | null;
  switchSchool: (schoolId: string) => Promise<{ success: boolean; error?: string }>;
  refreshSchool: () => Promise<void>;
  signIn: (email: string, password: string, rememberMe?: boolean) => Promise<AuthActionResult>;
  signUp: (
    email: string,
    password: string,
    fullName: string,
    phone?: string,
  ) => Promise<AuthActionResult>;
  signInWithGoogle: () => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<AuthActionResult>;
  updatePassword: (newPassword: string) => Promise<AuthActionResult>;
  resendVerificationEmail: (email: string) => Promise<AuthActionResult>;
  refreshSession: () => Promise<void>;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

/**
 * Maps raw Supabase error messages to clear, safe, user-friendly copy
 * without leaking sensitive database internals or server stacks.
 */
function sanitizeAuthError(err: any): string {
  if (!err) return "An unexpected error occurred. Please try again.";
  const msg: string = (err.message || String(err)).toLowerCase();

  if (
    msg.includes("invalid login credentials") ||
    msg.includes("invalid_grant")
  ) {
    return "Invalid email address or password. Please verify your credentials.";
  }
  if (msg.includes("email not confirmed") || msg.includes("unverified")) {
    return "Your email address has not been verified yet. Please check your inbox for the confirmation link.";
  }
  if (
    msg.includes("user already registered") ||
    msg.includes("already exists")
  ) {
    return "An account with this email address already exists. Please sign in instead.";
  }
  if (msg.includes("password should be at least")) {
    return "Password must be at least 6 characters long.";
  }
  if (msg.includes("rate limit") || msg.includes("too many requests")) {
    return "Too many requests. Please wait a few moments before trying again.";
  }
  if (msg.includes("network") || msg.includes("fetch")) {
    return "Network connection error. Please check your internet connection.";
  }
  return err.message || "Authentication failed. Please check your inputs.";
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [user, setUser] = useState<User | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [school, setSchool] = useState<School | null>(null);
  const [availableSchools, setAvailableSchools] = useState<School[]>([]);
  const [currentAcademicYear, setCurrentAcademicYear] = useState<AcademicYear | null>(null);
  const [loading, setLoading] = useState<boolean>(true);

  /**
   * Resolves the application-level user profile.
   * If a Supabase `profiles` table is present, it fetches the server-enforced record.
   * Otherwise, it constructs a safe profile from validated Supabase user metadata.
   * NOTE: super_admin role can NEVER be assigned through client metadata.
   */
  const resolveUserProfile = useCallback(
    async (authUser: User): Promise<UserProfile> => {
      if (!authUser?.id) {
        throw new Error("Cannot resolve profile for unauthenticated user.");
      }

      try {
        if (isSupabaseConfigured) {
          // Attempt query from application profiles table by auth_id (the authenticated user's Auth UUID)
          const { data: dbProfile, error } = await supabase
            .from("profiles")
            .select("*")
            .eq("auth_id", authUser.id)
            .maybeSingle();

          if (!error && dbProfile) {
            let resolvedSchoolId = dbProfile.school_id || null;
            if (!resolvedSchoolId) {
              const { data: createdSchool } = await supabase
                .from("schools")
                .select("id")
                .eq("created_by", authUser.id)
                .maybeSingle();
              if (createdSchool?.id) {
                resolvedSchoolId = createdSchool.id;
                const profileUpdatePayload = { school_id: resolvedSchoolId };
                await supabase
                  .from("profiles")
                  .update(profileUpdatePayload)
                  .eq("auth_id", authUser.id);
              } else if (authUser.user_metadata?.school_id) {
                resolvedSchoolId = authUser.user_metadata.school_id;
              }
            }

            return {
              id: dbProfile.id,
              auth_id: dbProfile.auth_id,
              email: dbProfile.email || authUser.email || "",
              full_name:
                dbProfile.full_name ||
                authUser.user_metadata?.full_name ||
                "School Administrator",
              role: (dbProfile.role || authUser.user_metadata?.role || "school_admin") as UserRole,
              school_id: resolvedSchoolId,
              phone: dbProfile.phone,
              onboarding_completed: Boolean(dbProfile.onboarding_completed),
              current_onboarding_step:
                dbProfile.current_onboarding_step || "/onboarding/school",
              created_at: dbProfile.created_at,
            };
          }
        }
      } catch (err) {
        console.warn("Notice: resolving database profile encountered an issue:", err);
      }

      // Default safe fallback from Supabase user metadata
      // Ensure that super_admin cannot be assigned through user metadata tampering
      let assignedRole: UserRole =
        (authUser.user_metadata?.role as UserRole) || "school_admin";
      if (assignedRole === "super_admin") {
        assignedRole = "school_admin";
      }

      let fallbackSchoolId = authUser.user_metadata?.school_id || null;
      if (!fallbackSchoolId && isSupabaseConfigured) {
        try {
          const { data: createdSchool } = await supabase
            .from("schools")
            .select("id")
            .eq("created_by", authUser.id)
            .maybeSingle();
          if (createdSchool?.id) {
            fallbackSchoolId = createdSchool.id;
          }
        } catch {}
      }

      // Ensure a corresponding row exists in profiles table for RLS checks
      if (isSupabaseConfigured && authUser.id && authUser.email) {
        try {
          const profileUpsertPayload = {
            auth_id: authUser.id,
            email: authUser.email,
            full_name:
              authUser.user_metadata?.full_name ||
              authUser.email.split("@")[0] ||
              "School Administrator",
            role: assignedRole,
            school_id: fallbackSchoolId,
            onboarding_completed: Boolean(
              authUser.user_metadata?.onboarding_completed,
            ),
            current_onboarding_step:
              authUser.user_metadata?.current_onboarding_step ||
              "/onboarding/school",
          };
          const { data: createdProfile } = await supabase
            .from("profiles")
            .upsert(
              profileUpsertPayload,
              { onConflict: "auth_id" },
            )
            .select()
            .maybeSingle();

          if (createdProfile) {
            return {
              id: createdProfile.id,
              auth_id: createdProfile.auth_id,
              email: createdProfile.email || authUser.email || "",
              full_name: createdProfile.full_name,
              role: (createdProfile.role || assignedRole) as UserRole,
              school_id: createdProfile.school_id || fallbackSchoolId,
              phone: createdProfile.phone,
              onboarding_completed: Boolean(createdProfile.onboarding_completed),
              current_onboarding_step:
                createdProfile.current_onboarding_step || "/onboarding/school",
              created_at: createdProfile.created_at,
            };
          }
        } catch (err) {
          console.warn("Could not upsert fallback profile row:", err);
        }
      }

      return {
        id: authUser.id,
        auth_id: authUser.id,
        email: authUser.email || "",
        full_name:
          authUser.user_metadata?.full_name ||
          authUser.email?.split("@")[0] ||
          "School Administrator",
        role: assignedRole,
        school_id: fallbackSchoolId,
        onboarding_completed: Boolean(
          authUser.user_metadata?.onboarding_completed,
        ),
        current_onboarding_step:
          authUser.user_metadata?.current_onboarding_step ||
          "/onboarding/school",
        created_at: authUser.created_at,
      };
    },
    [],
  );

  const lastAuthUserIdRef = useRef<string | null>(null);

  const loadTenantContextForUser = useCallback(
    async (authUser: User, preferredSchoolId?: string | null) => {
      if (lastAuthUserIdRef.current && lastAuthUserIdRef.current !== authUser.id) {
        clearTenantLocalCaches();
      }
      lastAuthUserIdRef.current = authUser.id;

      const userProfile = await resolveUserProfile(authUser);
      const { schools: authSchools } = await getAuthorizedSchoolsForUser(authUser.id);

      const storedSchoolId =
        typeof localStorage !== "undefined"
          ? localStorage.getItem("myzkool_active_school_id")
          : null;

      // Only accept preferred/cached/profile school if user holds verified membership
      const candidateIds = [preferredSchoolId, storedSchoolId, userProfile.school_id];
      const selectedSchool =
        candidateIds
          .map((id) => (id ? authSchools.find((s) => s.id === id) || null : null))
          .find((s): s is School => s !== null) ??
        authSchools[0] ??
        null;

      if (typeof localStorage !== "undefined") {
        if (selectedSchool?.id) {
          localStorage.setItem("myzkool_active_school_id", selectedSchool.id);
        } else {
          localStorage.removeItem("myzkool_active_school_id");
        }
      }

      const effectiveProfile: UserProfile = {
        ...userProfile,
        school_id: selectedSchool?.id ?? null,
      };

      let ay: AcademicYear | null = null;
      if (selectedSchool?.id) {
        const { academicYear } = await getCurrentAcademicYear(selectedSchool.id);
        ay = academicYear;
      }

      return {
        profile: effectiveProfile,
        school: selectedSchool,
        availableSchools: authSchools,
        academicYear: ay,
      };
    },
    [resolveUserProfile],
  );

  // Initialize and listen to Supabase Auth state
  useEffect(() => {
    let isMounted = true;

    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    async function initializeAuth() {
      try {
        const { data, error } = await supabase.auth.getSession();
        if (error) {
          console.warn(
            "Could not retrieve initial Supabase session:",
            error.message,
          );
        }
        if (isMounted) {
          if (data?.session?.user) {
            // Check remember-me / active session state
            const isRemembered =
              typeof localStorage !== "undefined" &&
              localStorage.getItem("myzkool_remember_me") === "true";
            const isSessionActive =
              typeof sessionStorage !== "undefined" &&
              sessionStorage.getItem("myzkool_session_active") === "true";

            // If user closed browser and did NOT choose Remember Me, clear session
            if (!isRemembered && !isSessionActive) {
              await supabase.auth.signOut().catch(() => {});
              if (isMounted) {
                setSession(null);
                setUser(null);
                setProfile(null);
                setSchool(null);
                setAvailableSchools([]);
                setCurrentAcademicYear(null);
              }
              return;
            }

            // Session is active and preserved
            if (typeof sessionStorage !== "undefined") {
              sessionStorage.setItem("myzkool_session_active", "true");
            }

            setSession(data.session);
            setUser(data.session.user);
            const ctx = await loadTenantContextForUser(data.session.user);
            if (isMounted) {
              setProfile(ctx.profile);
              setSchool(ctx.school);
              setAvailableSchools(ctx.availableSchools);
              setCurrentAcademicYear(ctx.academicYear);
            }
          } else {
            lastAuthUserIdRef.current = null;
            clearTenantLocalCaches();
            setSession(null);
            setUser(null);
            setProfile(null);
            setSchool(null);
            setAvailableSchools([]);
            setCurrentAcademicYear(null);
          }
        }
      } catch (err) {
        console.warn("Failed to initialize auth session:", err);
      } finally {
        if (isMounted) setLoading(false);
      }
    }

    initializeAuth();

    // Subscribe to auth state changes
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (!isMounted) return;

      // Avoid redundant execution on INITIAL_SESSION as initializeAuth handles startup
      if (event === "INITIAL_SESSION") {
        return;
      }

      setSession(newSession);
      setUser(newSession?.user ?? null);

      if (newSession?.user) {
        if (typeof sessionStorage !== "undefined") {
          sessionStorage.setItem("myzkool_session_active", "true");
        }
        // Defer database queries outside GoTrue's synchronous execution tick
        setTimeout(async () => {
          if (!isMounted) return;
          try {
            const ctx = await loadTenantContextForUser(newSession.user);
            if (isMounted) {
              setProfile(ctx.profile);
              setSchool(ctx.school);
              setAvailableSchools(ctx.availableSchools);
              setCurrentAcademicYear(ctx.academicYear);
            }
          } catch (err) {
            console.warn("Failed to resolve user context on auth state change:", err);
          } finally {
            if (isMounted) setLoading(false);
          }
        }, 0);
      } else {
        lastAuthUserIdRef.current = null;
        clearTenantLocalCaches();
        setProfile(null);
        setSchool(null);
        setAvailableSchools([]);
        setCurrentAcademicYear(null);
        setLoading(false);
      }
    });

    return () => {
      isMounted = false;
      subscription?.unsubscribe();
    };
  }, [loadTenantContextForUser]);

  const signIn = async (
    email: string,
    password: string,
    rememberMe: boolean = false,
  ): Promise<AuthActionResult> => {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        error:
          "Supabase is not configured. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
      };
    }

    try {
      setLoading(true);
      const cleanEmail = email.trim().toLowerCase();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        return { success: false, error: sanitizeAuthError(error) };
      }

      // Persist Remember Me & active session status
      if (typeof localStorage !== "undefined") {
        if (rememberMe) {
          localStorage.setItem("myzkool_remember_me", "true");
          localStorage.setItem("myzkool_remembered_login_email", cleanEmail);
        } else {
          localStorage.removeItem("myzkool_remember_me");
        }
      }
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem("myzkool_session_active", "true");
      }

      let resolvedProfile: UserProfile | undefined = undefined;

      if (data.user) {
        clearTenantLocalCaches();
        setUser(data.user);
        setSession(data.session);
        const ctx = await loadTenantContextForUser(data.user);
        resolvedProfile = ctx.profile;
        setProfile(ctx.profile);
        setSchool(ctx.school);
        setAvailableSchools(ctx.availableSchools);
        setCurrentAcademicYear(ctx.academicYear);
      }

      return { success: true, profile: resolvedProfile };
    } catch (err: any) {
      return { success: false, error: sanitizeAuthError(err) };
    } finally {
      setLoading(false);
    }
  };

  const signUp = async (
    email: string,
    password: string,
    fullName: string,
    phone?: string,
  ): Promise<AuthActionResult> => {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        error:
          "Supabase is not configured. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
      };
    }

    try {
      setLoading(true);
      const siteUrl = window.location.origin;
      const { data, error } = await supabase.auth.signUp({
        email: email.trim().toLowerCase(),
        password,
        options: {
          data: {
            full_name: fullName.trim(),
            role: "school_admin",
            phone: phone ? phone.trim() : undefined,
            onboarding_completed: false,
            current_onboarding_step: "/onboarding/school",
          },
          emailRedirectTo: `${siteUrl}/verify`,
        },
      });

      if (error) {
        return { success: false, error: sanitizeAuthError(error) };
      }

      // If user is returned and identities are empty or user has not confirmed email
      const needsEmailVerification = !data.session && Boolean(data.user);

      if (data.user && data.session) {
        setUser(data.user);
        setSession(data.session);
        const resolved = await resolveUserProfile(data.user);
        setProfile(resolved);
        const { school: userSchool } = await getSchoolForCurrentUser(
          data.user.id,
          resolved.school_id,
        );
        setSchool(userSchool);
      }

      return {
        success: true,
        needsEmailVerification,
      };
    } catch (err) {
      return { success: false, error: sanitizeAuthError(err) };
    } finally {
      setLoading(false);
    }
  };

  const signInWithGoogle = async (): Promise<AuthActionResult> => {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        error:
          "Supabase is not configured. Please set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.",
      };
    }

    // In the AI Studio preview environment, Google Sign-In is blocked in iframes due to
    // Google's X-Frame-Options: DENY policy. We instruct the user to open the app in a new tab first.
    if (window !== window.top) {
      return {
        success: false,
        error:
          "Google Sign-In is blocked inside this preview frame. Please click the 'Open in new tab' button at the top right of this preview window to use Google Sign-In.",
      };
    }

    try {
      setLoading(true);
      const redirectUrl = `${window.location.origin}/login`;
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: {
          redirectTo: redirectUrl,
          queryParams: {
            access_type: "offline",
            prompt: "consent",
          },
        },
      });

      if (error) {
        return { success: false, error: sanitizeAuthError(error) };
      }

      return { success: true };
    } catch (err) {
      return { success: false, error: sanitizeAuthError(err) };
    } finally {
      setLoading(false);
    }
  };

  const signOut = async (): Promise<void> => {
    if (isSupabaseConfigured) {
      try {
        await supabase.auth.signOut();
      } catch (err) {
        console.error("Error during Supabase sign-out:", err);
      }
    }
    lastAuthUserIdRef.current = null;
    clearTenantLocalCaches();
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem("myzkool_remember_me");
    }
    if (typeof sessionStorage !== "undefined") {
      sessionStorage.removeItem("myzkool_session_active");
    }
    setUser(null);
    setSession(null);
    setProfile(null);
    setSchool(null);
    setAvailableSchools([]);
    setCurrentAcademicYear(null);
  };

  const resetPassword = async (email: string): Promise<AuthActionResult> => {
    if (!isSupabaseConfigured) {
      return {
        success: false,
        error: "Supabase is not configured.",
      };
    }

    try {
      const redirectUrl = `${window.location.origin}/reset-password`;
      const { error } = await supabase.auth.resetPasswordForEmail(
        email.trim().toLowerCase(),
        {
          redirectTo: redirectUrl,
        },
      );

      if (error) {
        return { success: false, error: sanitizeAuthError(error) };
      }

      return { success: true };
    } catch (err) {
      return { success: false, error: sanitizeAuthError(err) };
    }
  };

  const updatePassword = async (
    newPassword: string,
  ): Promise<AuthActionResult> => {
    if (!isSupabaseConfigured) {
      return { success: false, error: "Supabase is not configured." };
    }

    try {
      const { error } = await supabase.auth.updateUser({
        password: newPassword,
      });

      if (error) {
        return { success: false, error: sanitizeAuthError(error) };
      }

      return { success: true };
    } catch (err) {
      return { success: false, error: sanitizeAuthError(err) };
    }
  };

  const resendVerificationEmail = async (
    email: string,
  ): Promise<AuthActionResult> => {
    if (!isSupabaseConfigured) {
      return { success: false, error: "Supabase is not configured." };
    }

    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim().toLowerCase(),
        options: {
          emailRedirectTo: `${window.location.origin}/verify`,
        },
      });

      if (error) {
        return { success: false, error: sanitizeAuthError(error) };
      }

      return { success: true };
    } catch (err) {
      return { success: false, error: sanitizeAuthError(err) };
    }
  };

  const refreshSession = async (): Promise<void> => {
    if (!isSupabaseConfigured) return;
    try {
      const { data, error } = await supabase.auth.refreshSession();
      if (error || !data.session?.user) {
        if (typeof localStorage !== "undefined") {
          localStorage.removeItem("myzkool_remember_me");
        }
        if (typeof sessionStorage !== "undefined") {
          sessionStorage.removeItem("myzkool_session_active");
        }
        setSession(null);
        setUser(null);
        setProfile(null);
        setSchool(null);
        setAvailableSchools([]);
        setCurrentAcademicYear(null);
        return;
      }
      if (typeof sessionStorage !== "undefined") {
        sessionStorage.setItem("myzkool_session_active", "true");
      }
      setSession(data.session);
      setUser(data.session.user);
      const ctx = await loadTenantContextForUser(data.session.user);
      setProfile(ctx.profile);
      setSchool(ctx.school);
      setAvailableSchools(ctx.availableSchools);
      setCurrentAcademicYear(ctx.academicYear);
    } catch (err) {
      console.warn("Failed to refresh session:", err);
    }
  };

  const switchSchool = useCallback(
    async (newSchoolId: string): Promise<{ success: boolean; error?: string }> => {
      if (!newSchoolId) return { success: false, error: "School ID is required." };
      try {
        // Re-verify active memberships before allowing switch
        const verifiedSchools = user
          ? (await getAuthorizedSchoolsForUser(user.id)).schools
          : availableSchools;
        const target = verifiedSchools.find((s) => s.id === newSchoolId) || null;

        if (!target) {
          return {
            success: false,
            error: "Access denied: you are not authorized to switch to that school.",
          };
        }

        if (isSupabaseConfigured && user && typeof window !== "undefined") {
          const accessToken = session?.access_token;
          if (accessToken) {
            try {
              const apiRes = await fetch("/api/schools/switch", {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  Authorization: `Bearer ${accessToken}`,
                },
                body: JSON.stringify({ schoolId: newSchoolId }),
              });

              if (apiRes.status === 403) {
                const payload = await apiRes.json().catch(() => ({}));
                return {
                  success: false,
                  error:
                    payload?.error ||
                    "Cross-tenant access denied: unauthorized school switch.",
                };
              }
            } catch {
              // Fallback to direct authenticated profile update if backend API unreachable
              await supabase
                .from("profiles")
                .update({ school_id: newSchoolId })
                .eq("auth_id", user.id);
            }
          } else {
            await supabase
              .from("profiles")
              .update({ school_id: newSchoolId })
              .eq("auth_id", user.id);
          }
        }

        clearTenantLocalCaches({
          clearProfiles: isSupabaseConfigured,
          keepActiveSelection: false,
        });

        if (typeof localStorage !== "undefined") {
          localStorage.setItem("myzkool_active_school_id", newSchoolId);
        }

        setAvailableSchools(verifiedSchools);
        setSchool(target);
        setProfile((prev) => (prev ? { ...prev, school_id: newSchoolId } : null));

        const { academicYear: ay } = await getCurrentAcademicYear(newSchoolId);
        setCurrentAcademicYear(ay);

        return { success: true };
      } catch (err: any) {
        return { success: false, error: err?.message || "Failed to switch school." };
      }
    },
    [availableSchools, session?.access_token, user]
  );

  const refreshSchool = useCallback(async (): Promise<void> => {
    if (!user) return;
    const preferredId =
      (typeof localStorage !== "undefined"
        ? localStorage.getItem("myzkool_active_school_id")
        : null) ||
      school?.id ||
      profile?.school_id;
    const ctx = await loadTenantContextForUser(user, preferredId);
    setProfile(ctx.profile);
    setSchool(ctx.school);
    setAvailableSchools(ctx.availableSchools);
    setCurrentAcademicYear(ctx.academicYear);
  }, [loadTenantContextForUser, profile?.school_id, school?.id, user]);

  const value = useMemo(
    () => ({
      user,
      session,
      profile,
      role: profile?.role ?? null,
      schoolId: profile?.school_id ?? school?.id ?? null,
      school,
      loading,
      isAuthenticated: Boolean(user && session),
      availableSchools,
      currentAcademicYear,
      switchSchool,
      refreshSchool,
      signIn,
      signUp,
      signInWithGoogle,
      signOut,
      resetPassword,
      updatePassword,
      resendVerificationEmail,
      refreshSession,
    }),
    [
      user,
      session,
      profile,
      school,
      loading,
      availableSchools,
      currentAcademicYear,
      switchSchool,
      refreshSchool,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export function useAuth(): AuthContextType {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within an AuthProvider");
  }
  return context;
}
