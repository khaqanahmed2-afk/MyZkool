/**
 * School Service Layer
 * 
 * Handles:
 * - Subdomain normalization and validation
 * - Real-time uniqueness checks against Supabase
 * - School profile creation and association with the authenticated School Admin
 * - Onboarding step progression and state persistence
 * - Fallback local storage for offline / preview resilience
 */

import { supabase, isSupabaseConfigured } from "../lib/supabase";
import { resolveVerifiedAuthorizedSchools } from "../lib/schoolAuthorization";
import type {
  School,
  SchoolProfileInput,
  SubdomainCheckResult,
} from "../types/school";

// Reserved subdomains that cannot be claimed by schools
export const RESERVED_SUBDOMAINS = new Set([
  "www",
  "admin",
  "api",
  "app",
  "login",
  "register",
  "signup",
  "verify",
  "auth",
  "support",
  "help",
  "status",
  "portal",
  "mail",
  "myzkool",
  "my-zkool",
  "dev",
  "staging",
  "demo",
  "test",
  "billing",
  "account",
  "dashboard",
  "root",
  "superadmin",
  "cdn",
  "assets",
  "static",
  "secure",
  "dns",
  "mx",
  "smtp",
  "imap",
  "ftp",
  "ssh",
  "webhook",
  "parent",
  "parents",
  "student",
  "students",
  "teacher",
  "teachers",
  "erp",
  "pay",
  "payment",
]);

const LOCAL_STORAGE_KEY_PREFIX = "myzkool_school_profile_";

const TENANT_CACHE_PREFIXES = [
  LOCAL_STORAGE_KEY_PREFIX,
  "myzkool_website_",
  "myzkool_academic_year_",
  "myzkool_media_",
  "myzkool_cbse_",
  "myzkool_student_id_cards_",
];

function getSchoolCacheKey(schoolId: string): string {
  return `${LOCAL_STORAGE_KEY_PREFIX}school_${schoolId}`;
}

export function mapSchoolRow(d: any): School {
  return {
    id: d.id,
    name: d.name,
    subdomain: d.subdomain,
    school_type: d.school_type,
    affiliation_board: d.affiliation_board,
    official_email: d.official_email,
    contact_phone: d.contact_phone,
    address: d.address,
    city: d.city,
    district: d.district || "",
    state: d.state,
    pin_code: d.pin_code,
    logo_url: d.logo_url,
    onboarding_completed: Boolean(d.onboarding_completed),
    onboarding_step: d.onboarding_step || 1,
    created_by: d.created_by,
    created_at: d.created_at,
    updated_at: d.updated_at,
  };
}

/**
 * Clears cached school selection and tenant-scoped browser caches on logout,
 * user change, or school switch without disturbing remembered login email.
 */
export function clearTenantLocalCaches(options: { clearProfiles?: boolean; keepActiveSelection?: boolean } = {}): void {
  if (typeof localStorage === "undefined") return;
  const { clearProfiles = true, keepActiveSelection = false } = options;

  try {
    if (!keepActiveSelection) {
      localStorage.removeItem("myzkool_active_school_id");
    }

    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key) continue;
      if (!clearProfiles && key.startsWith(LOCAL_STORAGE_KEY_PREFIX)) {
        continue;
      }
      if (TENANT_CACHE_PREFIXES.some((prefix) => key.startsWith(prefix))) {
        keysToRemove.push(key);
      }
    }
    for (const key of keysToRemove) {
      localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage access errors
  }
}

/**
 * Updates cached school onboarding progress in localStorage without mutating
 * a different primary school's cached record during multi-school registration.
 */
export function updateCachedSchoolOnboardingStep(
  userId: string,
  schoolId: string,
  step: number,
  onboardingCompleted?: boolean
): School | undefined {
  if (typeof localStorage === "undefined") return undefined;

  const timestamp = new Date().toISOString();
  let updatedSchool: School | undefined;

  const applyUpdate = (key: string, requireMatchingSchoolId: boolean) => {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) return;
      const parsed = JSON.parse(raw) as School;
      if (requireMatchingSchoolId && parsed?.id !== schoolId) return;
      parsed.onboarding_step = Math.max(parsed.onboarding_step || 1, step);
      if (onboardingCompleted !== undefined) {
        parsed.onboarding_completed = onboardingCompleted;
      }
      parsed.updated_at = timestamp;
      localStorage.setItem(key, JSON.stringify(parsed));
      updatedSchool = parsed;
    } catch {
      // Non-fatal
    }
  };

  applyUpdate(getSchoolCacheKey(schoolId), false);
  if (userId) {
    applyUpdate(`${LOCAL_STORAGE_KEY_PREFIX}${userId}`, true);
  }

  return updatedSchool;
}

/**
 * Normalizes school name into a valid, safe subdomain slug
 */
export function normalizeSubdomain(name: string): string {
  if (!name) return "";

  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "") // remove accents
    .replace(/[^a-z0-9\s-]/g, "") // remove non-alphanumeric chars
    .trim()
    .replace(/\s+/g, "-") // spaces to hyphens
    .replace(/-+/g, "-") // collapse multiple hyphens
    .replace(/^-+|-+$/g, "") // trim hyphens from ends
    .slice(0, 48);
}

/**
 * Validates the syntactic and structural rules of a subdomain
 */
export function validateSubdomainFormat(subdomain: string): {
  isValid: boolean;
  error?: string;
} {
  const trimmed = subdomain.trim().toLowerCase();

  if (!trimmed) {
    return { isValid: false, error: "Subdomain cannot be empty." };
  }

  if (trimmed.length < 3) {
    return {
      isValid: false,
      error: "Subdomain must be at least 3 characters long.",
    };
  }

  if (trimmed.length > 48) {
    return {
      isValid: false,
      error: "Subdomain cannot exceed 48 characters.",
    };
  }

  if (RESERVED_SUBDOMAINS.has(trimmed)) {
    return {
      isValid: false,
      error: `'${trimmed}' is a reserved system address. Please pick another name.`,
    };
  }

  // Must start and end with alphanumeric, can have hyphens in between
  const regex = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?$/;
  if (!regex.test(trimmed)) {
    return {
      isValid: false,
      error:
        "Subdomain can only contain lowercase letters, numbers, and hyphens (cannot start or end with a hyphen).",
    };
  }

  return { isValid: true };
}

/**
 * Checks whether a subdomain is available in the system
 */
export async function checkSubdomainAvailability(
  rawSubdomain: string,
  currentSchoolId?: string | null
): Promise<SubdomainCheckResult> {
  const subdomain = rawSubdomain.trim().toLowerCase();

  // 1. Format check
  const formatValidation = validateSubdomainFormat(subdomain);
  if (!formatValidation.isValid) {
    const isReserved = RESERVED_SUBDOMAINS.has(subdomain);
    return {
      status: isReserved ? "reserved" : "invalid",
      isAvailable: false,
      message: formatValidation.error || "Invalid subdomain format.",
      subdomain,
    };
  }

  // 2. Query Supabase database
  if (isSupabaseConfigured) {
    try {
      // First attempt using the secure SECURITY DEFINER RPC function
      // This bypasses tenant SELECT RLS safely without exposing rows
      const { data: rpcAvailable, error: rpcError } = await supabase.rpc(
        "check_subdomain_availability",
        {
          p_subdomain: subdomain,
          p_current_school_id: currentSchoolId || null,
        }
      );

      if (!rpcError && typeof rpcAvailable === "boolean") {
        if (rpcAvailable) {
          return {
            status: "available",
            isAvailable: true,
            message: "Website address is available",
            subdomain,
          };
        } else {
          return {
            status: "taken",
            isAvailable: false,
            message: "This website address is already in use by another school.",
            subdomain,
          };
        }
      }

      // Fallback query if RPC is not present in local/test database
      const query = supabase
        .from("schools")
        .select("id, subdomain")
        .ilike("subdomain", subdomain);

      const { data, error } = await query;

      if (!error && data) {
        if (data.length > 0) {
          const match = data[0];
          if (currentSchoolId && match.id === currentSchoolId) {
            return {
              status: "available",
              isAvailable: true,
              message: "This is your current school address",
              subdomain,
            };
          }

          return {
            status: "taken",
            isAvailable: false,
            message: "This website address is already in use by another school.",
            subdomain,
          };
        }

        return {
          status: "available",
          isAvailable: true,
          message: "Website address is available",
          subdomain,
        };
      }
    } catch {
      // Fallback to local check if table is not yet accessible
    }
  }

  // 3. Fallback check from localStorage records
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(LOCAL_STORAGE_KEY_PREFIX)) {
        const itemStr = localStorage.getItem(key);
        if (itemStr) {
          const stored = JSON.parse(itemStr) as School;
          if (
            stored.subdomain?.toLowerCase() === subdomain &&
            (!currentSchoolId || stored.id !== currentSchoolId)
          ) {
            return {
              status: "taken",
              isAvailable: false,
              message: "This website address is already in use.",
              subdomain,
            };
          }
        }
      }
    }
  } catch {
    // Ignore storage parse issues
  }

  return {
    status: "available",
    isAvailable: true,
    message: "Website address is available",
    subdomain,
  };
}

/**
 * Loads the school record associated with the current user
 */
export async function getSchoolForCurrentUser(
  userId: string,
  schoolId?: string | null
): Promise<{ school: School | null; error?: string }> {
  if (!userId) {
    return { school: null, error: "Authentication required to fetch school." };
  }

  const { schools, error } = await getAuthorizedSchoolsForUser(userId);
  if (schoolId) {
    const authorizedMatch = schools.find((s) => s.id === schoolId) || null;
    if (!authorizedMatch) {
      return {
        school: null,
        error: error || "Unauthorized school access denied.",
      };
    }
    return { school: authorizedMatch };
  }

  return { school: schools[0] || null, error };
}

function getLocalAuthorizedSchoolsForUser(userId: string): School[] {
  if (typeof localStorage === "undefined" || !userId) return [];

  const list: School[] = [];
  const primaryUserKey = `${LOCAL_STORAGE_KEY_PREFIX}${userId}`;

  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (!key || !key.startsWith(LOCAL_STORAGE_KEY_PREFIX)) continue;
      const item = localStorage.getItem(key);
      if (!item) continue;
      try {
        const parsed = JSON.parse(item) as School;
        if (!parsed?.id) continue;
        // Strict ownership match for cached localStorage schools
        const belongsToUser =
          parsed.created_by === userId ||
          (!parsed.created_by && key === primaryUserKey);
        if (belongsToUser && !list.some((s) => s.id === parsed.id)) {
          list.push(parsed);
        }
      } catch {
        // Ignore malformed cache entries
      }
    }
  } catch {
    return [];
  }

  list.sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  return list;
}

/**
 * Loads ONLY schools for which the authenticated user holds verified access
 * (school creator, active school_members row, or profile assignment).
 */
export async function getAuthorizedSchoolsForUser(
  userId: string
): Promise<{ schools: School[]; error?: string }> {
  if (!userId) {
    return { schools: [] };
  }

  // 1. Query Supabase via strict RPC or explicit membership resolution
  if (isSupabaseConfigured) {
    try {
      if (typeof supabase.rpc === "function") {
        const { data: rpcData, error: rpcError } = await supabase.rpc(
          "get_my_authorized_schools"
        );
        if (!rpcError && Array.isArray(rpcData)) {
          return { schools: rpcData.map(mapSchoolRow) };
        }
      }

      const resolution = await resolveVerifiedAuthorizedSchools(supabase, userId);
      return {
        schools: resolution.authorizedSchools.map(mapSchoolRow),
      };
    } catch (err: any) {
      console.warn("getAuthorizedSchoolsForUser Supabase error:", err);
    }
  }

  // 2. Strict user-scoped localStorage fallback for offline / preview / unconfigured mode
  return { schools: getLocalAuthorizedSchoolsForUser(userId) };
}

/**
 * Resolves school context server-side strictly by subdomain lookup.
 * Used for public tenant websites, admissions landing, and parent portals.
 * Never trusts a client-supplied school_id.
 */
export async function getSchoolBySubdomain(
  subdomain: string
): Promise<{ school: School | null; error?: string }> {
  const cleanSubdomain = (subdomain || "").trim().toLowerCase();
  if (!cleanSubdomain) {
    return { school: null, error: "Subdomain is required." };
  }

  // 0. Guard against reserved platform subdomains (e.g. my-zkool, myzkool, app, www)
  if (
    RESERVED_SUBDOMAINS.has(cleanSubdomain) ||
    cleanSubdomain === "my-zkool" ||
    cleanSubdomain === "myzkool" ||
    cleanSubdomain.startsWith("my-zkool-") ||
    cleanSubdomain.startsWith("myzkool-")
  ) {
    return { school: null, error: "Reserved system address." };
  }

  // 1. Supabase lookup on schools table
  if (isSupabaseConfigured) {
    try {
      const { data, error } = await supabase
        .from("schools")
        .select("*")
        .ilike("subdomain", cleanSubdomain)
        .maybeSingle();

      if (!error && data) {
        return { school: data as unknown as School };
      }
    } catch (err: any) {
      console.warn("getSchoolBySubdomain Supabase schools error:", err);
    }

    // 1b. Fallback to published school_websites table (accessible by public/unauthenticated visitors)
    try {
      const { data: webData, error: webErr } = await supabase
        .from("school_websites")
        .select("*")
        .ilike("subdomain", cleanSubdomain)
        .eq("published", true)
        .maybeSingle();

      if (!webErr && webData) {
        return {
          school: {
            id: webData.school_id,
            name: webData.site_name,
            subdomain: webData.subdomain,
            school_type: "k12",
            affiliation_board: "CBSE",
            official_email: webData.contact_email || "",
            contact_phone: webData.contact_phone || "",
            address: webData.address || "",
            city: webData.city || "",
            state: webData.state || "",
            pin_code: webData.postal_code || "",
            logo_url: webData.logo_url || null,
            onboarding_completed: true,
            onboarding_step: 6,
            created_at: webData.created_at,
            updated_at: webData.updated_at,
          } as School,
        };
      }
    } catch (webErr: any) {
      console.warn("getSchoolBySubdomain school_websites error:", webErr);
    }
  }

  // 2. Local storage fallback
  try {
    if (typeof localStorage !== "undefined") {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(LOCAL_STORAGE_KEY_PREFIX)) {
          const itemStr = localStorage.getItem(key);
          if (itemStr) {
            const stored = JSON.parse(itemStr) as School;
            if (stored.subdomain?.toLowerCase() === cleanSubdomain) {
              return { school: stored };
            }
          }
        }
      }
    }
  } catch {}

  return { school: null, error: "School not found for the given subdomain." };
}

export interface SaveSchoolProfileParams {
  userId: string;
  userEmail: string;
  profileInput: SchoolProfileInput;
  existingSchoolId?: string | null;
  isNewSchool?: boolean;
  preserveProfileSession?: boolean;
}

/**
 * Saves or updates the School Profile
 * Ensures school_id association and progresses onboarding to Step 2
 */
export async function saveSchoolProfile({
  userId,
  userEmail: _userEmail,
  profileInput,
  existingSchoolId,
  isNewSchool = false,
  preserveProfileSession = false,
}: SaveSchoolProfileParams): Promise<{
  success: boolean;
  school?: School;
  error?: string;
}> {
  if (!userId) {
    return { success: false, error: "User is not authenticated." };
  }

  // 1. Field validations
  if (!profileInput.name?.trim()) {
    return { success: false, error: "Please enter your school name." };
  }
  if (profileInput.name.trim().length < 2) {
    return { success: false, error: "School name must be at least 2 characters." };
  }
  if (!profileInput.subdomain?.trim()) {
    return { success: false, error: "Please configure a website address for your school." };
  }
  if (!profileInput.school_type) {
    return { success: false, error: "Please select your school type/level." };
  }
  if (!profileInput.official_email?.trim()) {
    return { success: false, error: "Please provide an official school email address." };
  }
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  if (!emailRegex.test(profileInput.official_email.trim())) {
    return { success: false, error: "Please enter a valid email address." };
  }
  if (!profileInput.contact_phone?.trim()) {
    return { success: false, error: "Please provide a contact phone number." };
  }
  const phoneDigits = profileInput.contact_phone.replace(/\D/g, "");
  if (phoneDigits.length < 10) {
    return { success: false, error: "Please enter a valid contact phone number (at least 10 digits)." };
  }
  if (!profileInput.address?.trim()) {
    return { success: false, error: "Please enter the school address." };
  }
  if (profileInput.address.trim().length < 5) {
    return { success: false, error: "Please enter a complete campus address." };
  }
  if (!profileInput.city?.trim()) {
    return { success: false, error: "Please enter the city / village." };
  }
  if (profileInput.district !== undefined && !profileInput.district.trim()) {
    return { success: false, error: "Please enter the district." };
  }
  if (!profileInput.state?.trim()) {
    return { success: false, error: "Please select or enter the state." };
  }
  if (!profileInput.pin_code?.trim()) {
    return { success: false, error: "Please enter the postal PIN code." };
  }
  const cleanPin = profileInput.pin_code.trim();
  if (!/^\d{6}$/.test(cleanPin)) {
    return { success: false, error: "Please enter a valid 6-digit postal PIN code (e.g. 110001)." };
  }

  // 2. Resolve tenant school ownership: never trust arbitrary client-supplied school_id
  let existingUserSchool: School | null = null;
  if (isNewSchool && !existingSchoolId) {
    existingUserSchool = null;
  } else if (existingSchoolId) {
    const byId = await getSchoolForCurrentUser(userId, existingSchoolId);
    if (byId.school) {
      if (byId.school.created_by && byId.school.created_by !== userId) {
        return {
          success: false,
          error: "Unauthorized: You do not have permission to modify this school profile.",
        };
      }
      existingUserSchool = byId.school;
    } else {
      const existingResult = await getSchoolForCurrentUser(userId);
      if (existingResult.school && existingResult.school.id !== existingSchoolId) {
        return {
          success: false,
          error: "Unauthorized: You do not have permission to modify this school profile.",
        };
      }
      existingUserSchool = existingResult.school;
    }
  } else {
    const existingResult = await getSchoolForCurrentUser(userId);
    existingUserSchool = existingResult.school;
  }

  const verifiedSchoolId = existingUserSchool?.id || existingSchoolId || crypto.randomUUID();
  const shouldSyncProfile = !isNewSchool && !preserveProfileSession;

  // 3. Subdomain check (server-side verification)
  const normalizedSubdomain = normalizeSubdomain(profileInput.subdomain);
  const availability = await checkSubdomainAvailability(
    normalizedSubdomain,
    verifiedSchoolId
  );

  if (!availability.isAvailable) {
    return { success: false, error: availability.message };
  }

  const timestamp = new Date().toISOString();
  const currentStep = existingUserSchool?.onboarding_step || 1;
  const nextStep = Math.max(currentStep, 2);
  const resolvedDistrict = (profileInput.district !== undefined ? profileInput.district : profileInput.city).trim();

  const schoolRecord: School = {
    id: verifiedSchoolId,
    name: profileInput.name.trim(),
    subdomain: normalizedSubdomain,
    school_type: profileInput.school_type,
    affiliation_board: profileInput.affiliation_board || "cbse",
    official_email: profileInput.official_email.trim().toLowerCase(),
    contact_phone: profileInput.contact_phone.trim(),
    address: profileInput.address.trim(),
    city: profileInput.city.trim(),
    district: resolvedDistrict,
    state: profileInput.state.trim(),
    pin_code: cleanPin,
    onboarding_completed: existingUserSchool?.onboarding_completed || false,
    onboarding_step: nextStep, // Step 1 complete, advances to Step 2 without downgrading higher steps
    created_by: userId,
    created_at: existingUserSchool?.created_at || timestamp,
    updated_at: timestamp,
  };

  // 4. Persist to Supabase
  if (isSupabaseConfigured) {
    try {
      if (existingUserSchool) {
        // Enforce update strictly bounded to user's verified school and created_by
        const schoolUpdatePayload = {
          name: schoolRecord.name,
          subdomain: schoolRecord.subdomain,
          school_type: schoolRecord.school_type,
          affiliation_board: schoolRecord.affiliation_board,
          official_email: schoolRecord.official_email,
          contact_phone: schoolRecord.contact_phone,
          address: schoolRecord.address,
          city: schoolRecord.city,
          district: schoolRecord.district,
          state: schoolRecord.state,
          pin_code: schoolRecord.pin_code,
          onboarding_step: nextStep,
          updated_at: timestamp,
        };
        const { error: schoolError } = await supabase
          .from("schools")
          .update(schoolUpdatePayload)
          .eq("id", schoolRecord.id)
          .eq("created_by", userId);

        if (schoolError) {
          console.warn("Supabase school update error:", schoolError.message);
          if (schoolError.code === "23505") {
            return {
              success: false,
              error: "This website address is already registered. Please choose another.",
            };
          }
          return {
            success: false,
            error: "Failed to update school profile in database. Please try again.",
          };
        }
      } else {
        // Fresh creation with created_by = userId
        const schoolInsertPayload = {
          id: schoolRecord.id,
          name: schoolRecord.name,
          subdomain: schoolRecord.subdomain,
          school_type: schoolRecord.school_type,
          affiliation_board: schoolRecord.affiliation_board,
          official_email: schoolRecord.official_email,
          contact_phone: schoolRecord.contact_phone,
          address: schoolRecord.address,
          city: schoolRecord.city,
          district: schoolRecord.district,
          state: schoolRecord.state,
          pin_code: schoolRecord.pin_code,
          onboarding_completed: false,
          onboarding_step: nextStep,
          created_by: userId,
          created_at: timestamp,
          updated_at: timestamp,
        };
        const { error: schoolError } = await supabase.from("schools").insert(schoolInsertPayload);

        if (schoolError) {
          console.warn("Supabase school insert error:", schoolError.message);
          if (schoolError.code === "23505") {
            return {
              success: false,
              error: "This website address is already registered. Please choose another.",
            };
          }
          return {
            success: false,
            error: "Failed to save school profile to database. Please try again.",
          };
        }

        // Ensure creator receives explicit active owner membership in school_members
        try {
          await supabase
            .from("school_members")
            .upsert(
              {
                school_id: schoolRecord.id,
                user_id: userId,
                role: "owner",
                extra_permissions: [],
                active: true,
              },
              { onConflict: "school_id,user_id" }
            );
        } catch {
          // Trigger may have already created the owner membership row
        }
      }

      // Bind school_id to the user's profile via authorized RPC only during initial primary school onboarding
      if (shouldSyncProfile) {
        try {
          if (userId) {
            const { error: bindErr } = await supabase.rpc("set_active_school", {
              p_school_id: schoolRecord.id,
            });
            if (bindErr) {
              console.warn("Notice: set_active_school RPC error:", bindErr.message);
            }

            const profileUpdatePayload = {
              onboarding_completed: false,
              current_onboarding_step: "/onboarding/academics",
              updated_at: timestamp,
            };
            const { error: updateErr, data: updatedRows } = await supabase
              .from("profiles")
              .update(profileUpdatePayload)
              .eq("auth_id", userId)
              .select();

            if (updateErr) {
              console.warn("Notice: profiles update error:", updateErr.message);
            }

            // If no row existed yet, safely upsert non-authorization fields then bind school
            if (!updateErr && (!updatedRows || updatedRows.length === 0)) {
              const { data: authData } = await supabase.auth.getUser();
              const authUser = authData?.user;
              const profileUpsertPayload = {
                auth_id: userId,
                email: authUser?.email || profileInput.official_email || "",
                full_name:
                  authUser?.user_metadata?.full_name ||
                  authUser?.email?.split("@")[0] ||
                  "School Administrator",
                onboarding_completed: false,
                current_onboarding_step: "/onboarding/academics",
                updated_at: timestamp,
              };
              await supabase.from("profiles").upsert(
                profileUpsertPayload,
                { onConflict: "auth_id", ignoreDuplicates: true }
              );
              await supabase.rpc("set_active_school", {
                p_school_id: schoolRecord.id,
              });
            }
          }
        } catch (profileErr) {
          console.warn("Could not bind profile to school:", profileErr);
        }

        // Update auth user metadata so session has the link immediately
        try {
          await supabase.auth.updateUser({
            data: {
              school_id: schoolRecord.id,
              onboarding_step: nextStep,
              current_onboarding_step: "/onboarding/academics",
              onboarding_completed: false,
            },
          });
        } catch {
          // Safe fallback
        }
      }
    } catch (dbErr: any) {
      console.warn("Database save exception:", dbErr);
    }
  }

  // 5. Always persist to localStorage cache for instant resume & offline safety
  try {
    localStorage.setItem(
      getSchoolCacheKey(schoolRecord.id),
      JSON.stringify(schoolRecord)
    );
    if (shouldSyncProfile) {
      localStorage.setItem(
        `${LOCAL_STORAGE_KEY_PREFIX}${userId}`,
        JSON.stringify(schoolRecord)
      );
    }
  } catch {
    // Non-fatal
  }

  return {
    success: true,
    school: schoolRecord,
  };
}

/**
 * Marks onboarding as 100% complete for the school and admin user.
 * Enables direct access to /admin workspace.
 */
export async function completeOnboarding({
  schoolId,
  userId,
  preserveAdminSession = false,
}: {
  schoolId: string;
  userId: string;
  preserveAdminSession?: boolean;
}): Promise<{
  success: boolean;
  school?: School;
  error?: string;
}> {
  if (!schoolId || !userId) {
    return {
      success: false,
      error: "school_id and user_id are required to complete onboarding.",
    };
  }

  const timestamp = new Date().toISOString();

  // 1. Supabase update
  if (isSupabaseConfigured) {
    try {
      const schoolCompletePayload = {
        onboarding_completed: true,
        onboarding_step: 6,
        updated_at: timestamp,
      };
      await supabase
        .from("schools")
        .update(schoolCompletePayload)
        .eq("id", schoolId);

      if (!preserveAdminSession) {
        const profileCompletePayload = {
          onboarding_completed: true,
          current_onboarding_step: "/admin",
          updated_at: timestamp,
        };
        await supabase
          .from("profiles")
          .update(profileCompletePayload)
          .eq("auth_id", userId);

        await supabase.auth.updateUser({
          data: {
            onboarding_completed: true,
            onboarding_step: 6,
            current_onboarding_step: "/admin",
          },
        });
      }
    } catch (err) {
      console.warn("Supabase completeOnboarding update error:", err);
    }
  }

  // 2. Local storage cache update
  const updatedSchool = updateCachedSchoolOnboardingStep(userId, schoolId, 6, true);

  return {
    success: true,
    school: updatedSchool,
  };
}

/**
 * Updates the authoritative school logo in `public.schools`
 * and synchronizes with `fee_settings.logo_url` for backwards compatibility.
 */
export async function updateCentralSchoolLogo(
  schoolId: string,
  logoUrl: string | null
): Promise<{ success: boolean; error?: string }> {
  if (!schoolId) return { success: false, error: "School ID is required." };
  const timestamp = new Date().toISOString();

  if (isSupabaseConfigured) {
    try {
      // 1. Update authoritative school profile
      const { error: schoolErr } = await supabase
        .from("schools")
        .update({ logo_url: logoUrl, updated_at: timestamp })
        .eq("id", schoolId);

      if (schoolErr) {
        console.warn("Supabase updateCentralSchoolLogo error on schools table:", schoolErr.message);
      }

      // 2. Sync to fee_settings compatibility layer
      try {
        await supabase
          .from("fee_settings")
          .update({ logo_url: logoUrl, updated_at: timestamp })
          .eq("school_id", schoolId);
      } catch {
        // Non-fatal compatibility sync
      }
    } catch (e: any) {
      console.warn("Exception updating central school logo:", e);
    }
  }

  // 3. Local storage update
  try {
    if (typeof localStorage !== "undefined") {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(LOCAL_STORAGE_KEY_PREFIX)) {
          const raw = localStorage.getItem(key);
          if (raw) {
            try {
              const sc = JSON.parse(raw);
              if (sc.id === schoolId) {
                sc.logo_url = logoUrl || undefined;
                sc.updated_at = timestamp;
                localStorage.setItem(key, JSON.stringify(sc));
              }
            } catch {}
          }
        }
      }
      // Also update fee_settings cached object
      const feeKey = `myzkool_fee_settings_${schoolId}`;
      const feeRaw = localStorage.getItem(feeKey);
      if (feeRaw) {
        try {
          const fs = JSON.parse(feeRaw);
          fs.logo_url = logoUrl;
          localStorage.setItem(feeKey, JSON.stringify(fs));
        } catch {}
      }
    }
  } catch {}

  return { success: true };
}

/**
 * Updates school branding and contact info in `public.schools`
 * without touching unrelated school configuration.
 */
export async function updateCentralSchoolInfo(
  schoolId: string,
  info: {
    name?: string;
    address?: string;
    contact_phone?: string;
    official_email?: string;
    logo_url?: string | null;
  }
): Promise<{ success: boolean; error?: string }> {
  if (!schoolId) return { success: false, error: "School ID is required." };
  const timestamp = new Date().toISOString();

  const updatePayload: Record<string, any> = { updated_at: timestamp };
  if (info.name !== undefined) updatePayload.name = info.name.trim();
  if (info.address !== undefined) updatePayload.address = info.address.trim();
  if (info.contact_phone !== undefined) updatePayload.contact_phone = info.contact_phone.trim();
  if (info.official_email !== undefined) updatePayload.official_email = info.official_email.trim().toLowerCase();
  if (info.logo_url !== undefined) updatePayload.logo_url = info.logo_url;

  if (isSupabaseConfigured) {
    try {
      const { error } = await supabase
        .from("schools")
        .update(updatePayload)
        .eq("id", schoolId);

      if (error) {
        console.warn("Supabase updateCentralSchoolInfo error:", error.message);
        return { success: false, error: error.message };
      }

      // If logo_url was part of the update, keep fee_settings in sync
      if (info.logo_url !== undefined) {
        try {
          await supabase
            .from("fee_settings")
            .update({ logo_url: info.logo_url, updated_at: timestamp })
            .eq("school_id", schoolId);
        } catch {}
      }
    } catch (e: any) {
      return { success: false, error: e.message || "Failed to update school profile." };
    }
  }

  // Update localStorage
  try {
    if (typeof localStorage !== "undefined") {
      for (let i = 0; i < localStorage.length; i++) {
        const key = localStorage.key(i);
        if (key && key.startsWith(LOCAL_STORAGE_KEY_PREFIX)) {
          const raw = localStorage.getItem(key);
          if (raw) {
            try {
              const sc = JSON.parse(raw);
              if (sc.id === schoolId) {
                Object.assign(sc, updatePayload);
                localStorage.setItem(key, JSON.stringify(sc));
              }
            } catch {}
          }
        }
      }
    }
  } catch {}

  return { success: true };
}

