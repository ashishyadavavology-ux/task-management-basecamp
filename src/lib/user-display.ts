import type { User } from "@/lib/types";

type UserLike = Pick<User, "name" | "firstName" | "lastName" | "email">;

function isEmailLike(value: string) {
  return value.includes("@");
}

/** Single line name for lists — never duplicates email twice. */
export function getUserDisplayName(u: UserLike) {
  const parts = [u.firstName, u.lastName]
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p) && !isEmailLike(p))
    .join(" ")
    .trim();
  if (parts) return parts;
  if (u.name?.trim() && !isEmailLike(u.name)) return u.name.trim();
  if (u.name?.trim()) return u.name.trim();
  if (u.email) return u.email.split("@")[0] || u.email;
  return "User";
}

/** Show email on second line only when it adds info beyond the display name. */
export function shouldShowUserEmail(u: UserLike) {
  const display = getUserDisplayName(u);
  const email = u.email?.trim();
  if (!email) return false;
  if (email === display) return false;
  if (display.includes(email)) return false;
  return true;
}
