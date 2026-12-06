// Auth portal — split telemetry showcase (left) + login/register (right).
import { useEffect, useRef, useMemo, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Navigate, useNavigate } from "react-router-dom";
import { CheckCircle2, HeartPulse } from "lucide-react";
import { toast } from "sonner";

import { EcgSim } from "@/lib/ecg-sim";
import { apiErrorMessage } from "@/lib/errors";
import { homeFor, login, register, useMe } from "@/lib/session";
import type { Role } from "@/lib/types";
import EcgOscilloscope from "@/components/telemetry/EcgOscilloscope";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";

const FEATURES = [
  "Live Lead-II waveform on a clinical oscilloscope grid",
  "15-second session recorder — BPM, signal quality, raw samples",
  "Full ECG history with latest-vs-previous comparison",
  "Doctor console — assigned patients, trends, telemetry",
  "Phase 2 — Gen-AI cardiac copilot & analytics dashboard",
];

// Marketing strip: a deterministic synthetic trace computed once in render — no
// effects, StrictMode-proof, and friendly to prefers-reduced-motion.
function DemoStrip() {
  const samples = useMemo(() => {
    const sim = new EcgSim({ baseBpm: 74, quality: "excellent" });
    const out: number[] = [];
    for (let i = 0; i < 1200; i++) out.push(sim.sampleAt(i * 4)); // ~4.8 s of Lead II
    return out;
  }, []);
  const samplesRef = useRef(samples);
  return <EcgOscilloscope samplesRef={samplesRef} status="live" className="h-36 w-full" />;
}

export default function Auth() {
  const { data: me, isLoading } = useMe();
  const navigate = useNavigate();
  const [tab, setTab] = useState<"login" | "register">("login");

  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");
  const [regRole, setRegRole] = useState<Role>("patient");

  const loginMut = useMutation({
    mutationFn: login,
    onSuccess: (u) => {
      toast.success(`Welcome back, ${u.full_name}`);
      navigate(homeFor(u.role), { replace: true });
    },
    onError: (err) => toast.error(apiErrorMessage(err)),
  });

  const registerMut = useMutation({
    mutationFn: register,
    onSuccess: (u) => {
      toast.success(`Account created — welcome, ${u.full_name}`);
      navigate(homeFor(u.role), { replace: true });
    },
    onError: (err) => toast.error(apiErrorMessage(err)),
  });

  if (isLoading) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-background">
        <HeartPulse className="h-8 w-8 animate-pulse text-ecg" data-testid="auth-loading" />
      </div>
    );
  }
  if (me) return <Navigate to={homeFor(me.role)} replace />;

  return (
    <div className="grid min-h-svh lg:grid-cols-2">
      {/* Showcase */}
      <section className="relative hidden flex-col justify-center overflow-hidden bg-panel p-10 lg:flex">
        <img
          src="https://images.unsplash.com/photo-1688565631550-ff8aa569f71a?crop=entropy&cs=srgb&fm=jpg&q=85"
          alt=""
          className="absolute inset-0 h-full w-full object-cover opacity-15"
        />
        <div className="absolute inset-0 bg-gradient-to-br from-background/95 via-panel/80 to-background/95" />
        <div className="relative">
          <Badge variant="outline" className="border-sky-600/40 text-lead" data-testid="showcase-badge">
            IoT TELEMETRY · MINOR PROJECT
          </Badge>
          <h1 className="mt-6 max-w-md font-heading text-4xl font-semibold leading-tight text-foreground">
            See the heartbeat.
            <br />
            <span className="text-ecg">Understand the story.</span>
          </h1>
          <p className="mt-4 max-w-md text-sm leading-relaxed text-muted-foreground">
            ECG Care Hub streams single-lead ECG from a wearable ESP32 + AD8232 node into a clinical
            console — live monitoring, a full recording history per patient, and a Gen-AI cardiac
            copilot arriving in Phase 2.
          </p>
        </div>
        <div className="relative mt-8 w-full max-w-lg">
          <DemoStrip />
        </div>
        <ul className="relative mt-8 space-y-2.5">
          {FEATURES.map((f) => (
            <li key={f} className="flex items-start gap-2 text-sm text-foreground/90">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-ok" />
              {f}
            </li>
          ))}
        </ul>
      </section>

      {/* Auth card */}
      <section className="flex items-center justify-center p-6 sm:p-10">
        <Card className="w-full max-w-md border-border bg-panel">
          <CardHeader>
            <div className="mb-2 flex items-center gap-2 lg:hidden">
              <HeartPulse className="h-5 w-5 text-ecg" />
              <span className="font-heading font-semibold text-foreground">ECG Care Hub</span>
            </div>
            <CardTitle className="font-heading text-2xl">Clinical access</CardTitle>
            <CardDescription>
              Sign in or create an account. Patients get a private monitor + history; doctors get a
              console with their assigned patients.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Tabs value={tab} onValueChange={(v) => setTab(v as "login" | "register")}>
              <TabsList className="w-full" data-testid="auth-tabs">
                <TabsTrigger value="login" className="flex-1" data-testid="auth-tab-login">
                  Sign in
                </TabsTrigger>
                <TabsTrigger value="register" className="flex-1" data-testid="auth-tab-register">
                  Register
                </TabsTrigger>
              </TabsList>

              <TabsContent value="login" className="mt-4 space-y-4">
                <form
                  className="space-y-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    loginMut.mutate({ email: loginEmail.trim(), password: loginPassword });
                  }}
                  data-testid="login-form"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="login-email">Email</Label>
                    <Input
                      id="login-email"
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="you@hospital.com"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      data-testid="auth-email-input"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="login-password">Password</Label>
                    <Input
                      id="login-password"
                      type="password"
                      required
                      autoComplete="current-password"
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      data-testid="auth-password-input"
                    />
                  </div>
                  <Button type="submit" className="w-full" disabled={loginMut.isPending} data-testid="auth-login-button">
                    {loginMut.isPending ? "Signing in…" : "Sign in"}
                  </Button>
                </form>
              </TabsContent>

              <TabsContent value="register" className="mt-4 space-y-4">
                <form
                  className="space-y-4"
                  onSubmit={(e) => {
                    e.preventDefault();
                    registerMut.mutate({
                      email: regEmail.trim(),
                      password: regPassword,
                      full_name: regName.trim(),
                      role: regRole,
                    });
                  }}
                  data-testid="register-form"
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="reg-name">Full name</Label>
                    <Input
                      id="reg-name"
                      required
                      minLength={2}
                      placeholder="Rahul Sharma"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      data-testid="auth-name-input"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="reg-email">Email</Label>
                    <Input
                      id="reg-email"
                      type="email"
                      required
                      autoComplete="email"
                      placeholder="you@hospital.com"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      data-testid="auth-register-email-input"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="reg-password">Password</Label>
                    <Input
                      id="reg-password"
                      type="password"
                      required
                      minLength={8}
                      autoComplete="new-password"
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      data-testid="auth-register-password-input"
                    />
                    <p className="text-xs text-muted-foreground">At least 8 characters.</p>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="reg-role">I am a</Label>
                    <Select value={regRole} onValueChange={(value: string) => setRegRole(value as Role)}>
                      <SelectTrigger id="reg-role" data-testid="auth-role-select-trigger">
                        <SelectValue>{regRole === "doctor" ? "Doctor" : "Patient"}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="patient" data-testid="auth-role-option-patient">
                          Patient — monitor my own ECG
                        </SelectItem>
                        <SelectItem value="doctor" data-testid="auth-role-option-doctor">
                          Doctor — manage assigned patients
                        </SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                  <Button type="submit" className="w-full" disabled={registerMut.isPending} data-testid="auth-register-button">
                    {registerMut.isPending ? "Creating account…" : "Create account"}
                  </Button>
                </form>
              </TabsContent>
            </Tabs>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
