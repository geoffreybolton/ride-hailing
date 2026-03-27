// Dev auth helper that derives userId from `x-user-id` or `Authorization: Bearer dev-<id>`
export function authFromRequest(req: any, connectionParams: any) {
    let userId: string | null = null;
    let role: 'RIDER' | 'DRIVER' | 'ADMIN' = 'RIDER';
    const headers = req?.headers || (connectionParams?.headers) || {};
    const xuid = headers['x-user-id'] || headers['X-User-Id'];
    if (xuid) userId = Array.isArray(xuid) ? xuid[0] : xuid;
    const auth = headers['authorization'] || headers['Authorization'];
    if (!userId && typeof auth === 'string' && auth.startsWith('Bearer dev-')) {
        userId = auth.replace('Bearer dev-', '').trim();
    }

    // Uses a dev default user when no explicit user is provided
    if (!userId) userId = 'dev-user';
    return { userId, role };
}
