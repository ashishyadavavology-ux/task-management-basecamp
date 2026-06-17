import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { Mail, Lock, User as UserIcon, ArrowLeft, Loader2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  supabase,
  formatAuthError,
  supabaseConfigError,
  isSupabaseConfigured,
} from "@/integrations/supabase/client";
import { BrandLogo } from "@/components/brand-logo";
import { AlertCircle } from "lucide-react";
import { canSignUpWithEmail } from "@/lib/supabase/api";
import { OWNER_EMAIL } from "@/lib/permissions";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in — Basecamp" },
      { name: "description", content: "Sign in or create your Basecamp Project Management account." },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();
  const [loading, setLoading] = useState(false);
  const [mode, setMode] = useState<"signin" | "forgot">("signin");
  const [authTab, setAuthTab] = useState<"signin" | "signup">("signin");
  const [form, setForm] = useState({ name: "", email: "", password: "" });

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const handleSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.signInWithPassword({
      email: form.email,
      password: form.password,
    });
    setLoading(false);
    if (error) return toast.error(formatAuthError(error.message));
    toast.success("Welcome back!");
    navigate({ to: "/dashboard" });
  };

  const handleSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);

    try {
      const allowed = await canSignUpWithEmail(form.email.trim());
      if (!allowed) {
        setLoading(false);
        toast.error(
          "Sign up is invite-only. Ask Ashish (admin) to add your email, or use Sign in if you already registered.",
        );
        return;
      }
    } catch {
      setLoading(false);
      toast.error("Could not verify signup permission. Try again.");
      return;
    }

    const { data, error } = await supabase.auth.signUp({
      email: form.email.trim(),
      password: form.password,
      options: { data: { full_name: form.name.trim() } },
    });

    if (error) {
      setLoading(false);
      return toast.error(formatAuthError(error.message));
    }

    // Account created — don't stay logged in; user signs in from Sign in tab
    if (data.session) {
      await supabase.auth.signOut();
    }

    setLoading(false);
    setForm((f) => ({ ...f, name: "", password: "" }));
    setAuthTab("signin");
    toast.success("Account created! Now sign in with your email and password.");
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    const { error } = await supabase.auth.resetPasswordForEmail(form.email, {
      redirectTo: window.location.origin + "/reset-password",
    });
    setLoading(false);
    if (error) return toast.error(formatAuthError(error.message));
    toast.success("Password reset link sent to your email.");
    setMode("signin");
  };

  return (
    <div className="grid min-h-screen lg:grid-cols-[1.1fr_1fr]">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-primary p-12 text-primary-foreground lg:flex">
        <div className="pointer-events-none absolute inset-0 paper-texture opacity-30" />
        <div className="pointer-events-none absolute -right-20 -top-20 h-80 w-80 rounded-full bg-white/10 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-16 -left-16 h-64 w-64 rounded-full bg-black/10 blur-3xl" />

        <Link to="/" className="relative">
          <BrandLogo className="text-primary-foreground [&_div]:bg-primary-foreground [&_div]:text-primary [&_span]:text-primary-foreground" />
        </Link>

        <div className="relative space-y-6">
          <blockquote className="font-display text-4xl font-semibold leading-[1.15]">
            "Finally, a tool our team actually wants to open every morning."
          </blockquote>
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-primary-foreground/20 font-display font-bold">
              A
            </div>
            <div>
              <p className="text-sm font-semibold">Ashish Yadav</p>
              <p className="text-sm text-primary-foreground/70">Basecamp Project Management</p>
            </div>
          </div>
        </div>

        <p className="relative text-sm text-primary-foreground/60">© {new Date().getFullYear()} Basecamp Project Management</p>
      </div>

      <div className="flex items-center justify-center bg-background p-6 paper-texture">
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4 }}
          className="w-full max-w-sm"
        >
          <div className="mb-8 lg:hidden">
            <BrandLogo />
          </div>

          {!isSupabaseConfigured && supabaseConfigError && (
            <div className="mb-4 flex gap-3 rounded-2xl border-2 border-destructive/30 bg-destructive/5 p-4 text-sm">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
              <div>
                <p className="font-semibold text-destructive">Supabase not configured</p>
                <p className="mt-1 text-muted-foreground">{supabaseConfigError}</p>
                <p className="mt-2 text-xs text-muted-foreground">
                  Edit <code className="rounded bg-muted px-1">.env</code> in the project folder, then restart{" "}
                  <code className="rounded bg-muted px-1">npm run dev</code>.
                </p>
              </div>
            </div>
          )}

          {mode === "forgot" ? (
            <Card className="gap-5 rounded-2xl border-2 p-7">
              <button
                onClick={() => setMode("signin")}
                className="flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
              >
                <ArrowLeft className="h-4 w-4" /> Back to sign in
              </button>
              <div>
                <h1 className="font-display text-2xl font-semibold">Reset password</h1>
                <p className="mt-1.5 text-sm text-muted-foreground">We'll send a link to your email.</p>
              </div>
              <form onSubmit={handleForgot} className="space-y-4">
                <Field icon={Mail} type="email" placeholder="you@company.com" value={form.email} onChange={set("email")} label="Email" />
                <Button type="submit" className="w-full rounded-full" disabled={loading}>
                  {loading && <Loader2 className="h-4 w-4 animate-spin" />} Send reset link
                </Button>
              </form>
            </Card>
          ) : (
            <Card className="gap-5 rounded-2xl border-2 p-7 shadow-[var(--shadow-card)]">
              <div>
                <h1 className="font-display text-2xl font-semibold">Welcome back</h1>
                <p className="mt-1.5 text-sm text-muted-foreground">Sign in with your email and password.</p>
              </div>

              <Tabs value={authTab} onValueChange={(v) => setAuthTab(v as "signin" | "signup")}>
                {authTab === "signup" ? (
                  <TabsList className="grid w-full grid-cols-2 rounded-xl bg-muted p-1">
                    <TabsTrigger value="signin" className="rounded-lg">Sign in</TabsTrigger>
                    <TabsTrigger value="signup" className="rounded-lg">Sign up</TabsTrigger>
                  </TabsList>
                ) : (
                  <div className="flex items-center justify-between">
                    <p className="text-sm font-medium">Sign in to your account</p>
                    <button
                      type="button"
                      onClick={() => setAuthTab("signup")}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Invited? Sign up once
                    </button>
                  </div>
                )}

                <TabsContent value="signin">
                  <form onSubmit={handleSignIn} className="space-y-4 pt-3">
                    <Field icon={Mail} type="email" placeholder="you@company.com" value={form.email} onChange={set("email")} label="Email" />
                    <Field icon={Lock} type="password" placeholder="••••••••" value={form.password} onChange={set("password")} label="Password" />
                    <button type="button" onClick={() => setMode("forgot")} className="text-xs font-medium text-primary hover:underline">
                      Forgot password?
                    </button>
                    <Button type="submit" className="w-full rounded-full" disabled={loading}>
                      {loading && <Loader2 className="h-4 w-4 animate-spin" />} Sign in
                    </Button>
                  </form>
                </TabsContent>

                <TabsContent value="signup">
                  <form onSubmit={handleSignUp} className="space-y-4 pt-3">
                    <Field icon={UserIcon} type="text" placeholder="Your name" value={form.name} onChange={set("name")} label="Full name" />
                    <Field icon={Mail} type="email" placeholder="you@company.com" value={form.email} onChange={set("email")} label="Email" />
                    <Field icon={Lock} type="password" placeholder="At least 8 characters" value={form.password} onChange={set("password")} label="Password" />
                    <Button type="submit" className="w-full rounded-full" disabled={loading}>
                      {loading && <Loader2 className="h-4 w-4 animate-spin" />} Create account
                    </Button>
                  </form>
                </TabsContent>
              </Tabs>

              <p className="text-center text-xs text-muted-foreground">
                Admin: {OWNER_EMAIL} · Team members sign up once when invited, then sign in only.
              </p>
            </Card>
          )}
        </motion.div>
      </div>
    </div>
  );
}

function Field({
  icon: Icon,
  label,
  ...props
}: { icon: typeof Mail; label: string } & React.InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</Label>
      <div className="relative">
        <Icon className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="h-11 rounded-xl border-2 pl-10" required {...props} />
      </div>
    </div>
  );
}
