/** Service tokens start with pscale_tkn_; older ones are pasted as <id>:<token>. */
export function tokenProblem(value: string): 'empty' | 'password' | 'format' | null {
    const token = value.trim();
    if (!token) return 'empty';
    if (/^pscale_pw_/.test(token)) return 'password';
    if (/^pscale_tkn_[A-Za-z0-9_-]{16,512}$/.test(token)) return null;
    if (/^[a-z0-9]{6,64}:[A-Za-z0-9_-]{16,512}$/.test(token)) return null;
    return 'format';
}
