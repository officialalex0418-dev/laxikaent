import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { Button, Input, Card } from '@/components/ui';
import { ROLE_HOME, getRoleHome } from '@/lib/utils';

import { getSocketBaseURL } from '@/api/client';

export default function Login() {
  const { login } = useAuth();
  const { branding } = useTheme();
  const navigate = useNavigate();
  const [form, setForm] = useState({ email: '', password: '' });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError(''); setLoading(true);
    try {
      const user = await login(form.email, form.password);
      navigate(getRoleHome(user));
    } catch (err) {
      console.error('Login error:', err);
      const msg = err.response?.data?.message?.toLowerCase() || '';

      if (msg.includes('invalid') || msg.includes('password')) {
        setError('Incorrect email or password. Please try again or reset your password if you forgot it.');
      } else if (msg.includes('suspended') || msg.includes('deactivated')) {
        setError('Your account has been suspended or deactivated. Please contact your company administrator.');
      } else if (msg.includes('device') || msg.includes('primary')) {
        setError(err.response?.data?.message || 'Login restricted to your primary device.');
      } else if (err.code === 'ERR_NETWORK') {
        const targetUrl = getSocketBaseURL();
        setError(`Unable to reach backend server at (${targetUrl || 'unknown'}). Please check if server is live.`);
      } else {
        setError(`Error: ${err.response?.data?.message || err.message || 'Something went wrong'}`);
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
    <div className="fixed inset-0 bg-gradient-to-br from-primary-900 via-primary-800 to-emerald-900" />
    <div className="auth-page-root relative flex min-h-screen items-center justify-center p-4 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] overflow-y-auto">
      <Card className="w-full max-w-md p-8">
        <div className="mb-8 text-center">
          <div className="mx-auto mb-3 flex h-16 w-16 items-center justify-center overflow-hidden rounded-2xl bg-white shadow-sm border border-slate-100 dark:border-slate-800">
            {branding.logoUrl ? <img src={branding.logoUrl} alt="Logo" className="h-full w-full object-cover rounded-2xl" /> : <MapPin className="h-7 w-7 text-primary-600" />}
          </div>
          <h1 className="text-2xl font-bold">{branding.appName}</h1>
          <p className="text-sm text-slate-500">{branding.tagline || 'Trading * Distribution * Growth'}</p>
        </div>

        {error && <div className="mb-4 rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600 dark:bg-red-900/30 dark:text-red-300">{error}</div>}

        <form onSubmit={submit} className="space-y-4">
          <Input label="Email" type="email" required value={form.email}
            onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@company.com" />
          <Input label="Password" type="password" required value={form.password}
            onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="••••••••" />
          <Button type="submit" loading={loading} className="w-full">Sign In</Button>
        </form>

        <div className="mt-4 text-center">
          <Link to="/forgot-password" className="text-sm text-primary-600 hover:underline">Forgot password?</Link>
        </div>
      </Card>
      </div>
    </>
  );
}
