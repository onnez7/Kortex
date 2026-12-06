export interface LearnHouseUserProfile {
  learnhouseId: string;
  username: string;
  email: string;
  displayName: string;
  avatarUrl: string;
}

export type LearnHouseAuthOutcome =
  | { ok: true; profile: LearnHouseUserProfile }
  | { ok: false; status: number; reason: 'invalid_credentials' | 'rate_limited' | 'unreachable' };

interface LearnHouseLoginResponse {
  user?: {
    id?: number | string;
    user_uuid?: string;
    username?: string;
    email?: string;
    first_name?: string;
    last_name?: string;
    avatar_image?: string;
  };
  tokens?: {
    access_token?: string;
  };
}

async function tryLearnHouseEndpoint(
  baseUrl: string,
  emailOrUsername: string,
  password: string,
  extraHeaders: Record<string, string> = {}
): Promise<Response> {
  const form = new URLSearchParams();
  form.set('username', emailOrUsername.trim());
  form.set('password', password);

  return fetch(`${baseUrl.replace(/\/$/, '')}/api/v1/auth/login`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
      ...extraHeaders,
    },
    body: form.toString(),
    redirect: 'manual',
    signal: AbortSignal.timeout(5500),
  });
}

/**
 * Validates user credentials directly against LearnHouse ("Orizn Academy").
 * First tries the low-latency internal Docker bridge (`http://host.docker.internal:8090`),
 * then falls back to `https://academy.orizn.digital` if running outside the homelab bridge.
 */
export async function authenticateWithLearnHouse(
  emailOrUsername: string,
  password: string
): Promise<LearnHouseAuthOutcome> {
  const internalUrl = process.env.LEARNHOUSE_INTERNAL_URL || 'http://host.docker.internal:8090';
  const publicUrl = process.env.LEARNHOUSE_PUBLIC_URL || 'https://academy.orizn.digital';
  const publicHost = (() => {
    try {
      return new URL(publicUrl).host;
    } catch {
      return 'academy.orizn.digital';
    }
  })();

  let res: Response | null = null;
  try {
    res = await tryLearnHouseEndpoint(internalUrl, emailOrUsername, password, {
      Host: publicHost,
      'X-Forwarded-Proto': 'https',
    });
    // If nginx returned a redirect (301/302/307/308) or upstream 5xx, fallback to public HTTPS URL
    if ((res.status >= 300 && res.status < 400) || res.status >= 500) {
      res = await tryLearnHouseEndpoint(publicUrl, emailOrUsername, password);
    }
  } catch {
    try {
      res = await tryLearnHouseEndpoint(publicUrl, emailOrUsername, password);
    } catch {
      return { ok: false, status: 503, reason: 'unreachable' };
    }
  }

  if (res.status === 429) {
    return { ok: false, status: 429, reason: 'rate_limited' };
  }

  if (res.status >= 500 || res.status === 408) {
    return { ok: false, status: res.status || 503, reason: 'unreachable' };
  }

  if (!res.ok) {
    return { ok: false, status: res.status || 401, reason: 'invalid_credentials' };
  }

  let data: LearnHouseLoginResponse = {};
  try {
    data = (await res.json()) as LearnHouseLoginResponse;
  } catch {
    return { ok: false, status: 502, reason: 'unreachable' };
  }

  const u = data.user;
  if (!u || (!u.id && !u.user_uuid && !u.email && !u.username)) {
    return { ok: false, status: 401, reason: 'invalid_credentials' };
  }

  const email = String(u.email || emailOrUsername).trim().toLowerCase();
  const username = String(u.username || email.split('@')[0] || 'aluno').trim();
  const fullName = [u.first_name, u.last_name]
    .map((s) => String(s || '').trim())
    .filter(Boolean)
    .join(' ');

  let avatarUrl = String(u.avatar_image || '').trim();
  if (avatarUrl && !avatarUrl.startsWith('http://') && !avatarUrl.startsWith('https://')) {
    avatarUrl = `${publicUrl.replace(/\/$/, '')}/${avatarUrl.replace(/^\//, '')}`;
  }

  return {
    ok: true,
    profile: {
      learnhouseId: String(u.user_uuid || u.id || email),
      username,
      email,
      displayName: fullName || username,
      avatarUrl,
    },
  };
}
