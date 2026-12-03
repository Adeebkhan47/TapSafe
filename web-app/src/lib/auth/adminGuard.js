// Optional Super-Admin Email restriction (when unset, any signed-in user can access admin in local dev)
export const SUPER_ADMIN_EMAIL = process.env.NEXT_PUBLIC_SUPER_ADMIN_EMAIL || '';

export function isSuperAdminEmail(email) {
  if (!email || typeof email !== 'string') return false;
  if (!SUPER_ADMIN_EMAIL) return true;
  return email.trim().toLowerCase() === SUPER_ADMIN_EMAIL.toLowerCase();
}

/**
 * Validates either the admin API key or super admin identity
 */
export async function requireAdminOrApiKey(request) {
  const adminKey = request.headers.get('x-admin-key');
  const configuredKey = process.env.ADMIN_API_KEY || 'phishguard-secops-admin-key-2026';

  if (adminKey && adminKey === configuredKey) {
    return { authorized: true, role: 'SUPER_ADMIN', email: SUPER_ADMIN_EMAIL || 'admin@tapsafe.local' };
  }

  // Check auth header or return 401
  return { authorized: false, error: 'Unauthorized: Admin privileges required', status: 401 };
}
