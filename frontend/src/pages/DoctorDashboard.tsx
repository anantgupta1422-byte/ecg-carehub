// Doctor console — list of all assigned patients (+ assign by email). Clicking a
// patient opens their three sections: monitor, AI Cardiac Copilot, AI Analytics.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { UserPlus } from "lucide-react";
import { toast } from "sonner";

import { apiDelete, apiGet, apiPost } from "@/lib/api";
import { apiErrorMessage } from "@/lib/errors";
import { useMe } from "@/lib/session";
import PatientCard from "@/components/telemetry/PatientCard";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import type { PatientSummary } from "@/lib/types";

export default function DoctorDashboard() {
  const { data: me } = useMe();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [assignEmail, setAssignEmail] = useState("");

  const listQ = useQuery({
    queryKey: ["doctor", "patients"],
    queryFn: () => apiGet<PatientSummary[]>("/doctor/patients"),
    refetchInterval: 15_000,
  });
  const patients = listQ.data ?? [];

  const assignMut = useMutation({
    mutationFn: (email: string) => apiPost<PatientSummary[]>("/doctor/assignments", { patient_email: email }),
    onSuccess: (list, email) => {
      qc.setQueryData(["doctor", "patients"], list);
      toast.success(`${email} assigned to you.`);
      setAssignEmail("");
    },
    onError: (err) => toast.error(apiErrorMessage(err)),
  });

  const unassignMut = useMutation({
    mutationFn: (assignmentId: string) => apiDelete("/doctor/assignments/" + assignmentId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["doctor"] });
      toast.success("Patient unassigned.");
    },
    onError: (err) => toast.error(apiErrorMessage(err)),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="font-mono text-xs uppercase tracking-widest text-lead">Doctor console</p>
          <h1 className="mt-1 font-heading text-3xl font-semibold text-foreground">{me?.full_name ?? "Doctor"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">Select a patient to open their monitor, AI copilot and analytics.</p>
        </div>
        <Badge variant="outline" className="border-sky-600/40 px-3 py-1.5 font-mono text-lead" data-testid="doctor-patient-count">
          {patients.length} assigned patient{patients.length === 1 ? "" : "s"}
        </Badge>
      </div>

      <Card className="border-border bg-panel" data-testid="patient-directory">
        <CardHeader className="flex-row flex-wrap items-end justify-between gap-4 space-y-0">
          <div>
            <CardTitle className="font-heading text-lg">My patients</CardTitle>
            <CardDescription>Patients must register first — assign them by their signup email.</CardDescription>
          </div>
          <form
            className="flex w-full max-w-md gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (assignEmail.trim()) assignMut.mutate(assignEmail.trim());
            }}
            data-testid="assign-form"
          >
            <Input
              type="email"
              required
              placeholder="patient@email.com"
              value={assignEmail}
              onChange={(e) => setAssignEmail(e.target.value)}
              data-testid="assign-email-input"
            />
            <Button type="submit" disabled={assignMut.isPending} className="shrink-0 gap-1.5" data-testid="assign-submit-button">
              <UserPlus className="h-4 w-4" />
              Assign
            </Button>
          </form>
        </CardHeader>
        <CardContent>
          {listQ.isError ? (
            <p className="text-sm text-err" data-testid="directory-error">
              Couldn't load your patient list — {apiErrorMessage(listQ.error)}.
            </p>
          ) : listQ.isLoading ? (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="directory-loading">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-28 animate-pulse rounded-lg bg-secondary" />
              ))}
            </div>
          ) : patients.length === 0 ? (
            <p className="py-8 text-center text-sm text-muted-foreground" data-testid="directory-empty">
              No patients assigned yet — add one by email above.
            </p>
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3" data-testid="patient-list">
              {patients.map((p) => (
                <PatientCard
                  key={p.assignment_id}
                  summary={p}
                  selected={false}
                  busy={unassignMut.isPending}
                  onOpen={() => navigate(`/doctor/patients/${p.patient.id}/monitor`)}
                  onUnassign={() => unassignMut.mutate(p.assignment_id)}
                />
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
