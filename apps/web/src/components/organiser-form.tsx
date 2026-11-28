"use client";

import { useEffect, useState } from "react";
import { COUNTRY_OPTIONS } from "@/lib/countries";
import { useWsMutation } from "@/lib/hooks";
import { Button, Dialog, Field, Input, Notice, Select, Textarea } from "./ui";

export type OrganiserInput = { id?: string; name: string; aliases: string[]; website?: string | null; type?: string | null; hq_country?: string | null; description?: string | null };

export function OrganiserForm({ open, onClose, onSaved, initial }: { open: boolean; onClose: () => void; onSaved: (id: string) => void; initial?: OrganiserInput }) {
  const blank = { name: "", aliases: "", website: "", type: "organiser", hq_country: "", description: "" };
  const fromInitial = () => initial ? {
    name: initial.name, aliases: initial.aliases.join(", "), website: initial.website ?? "", type: initial.type ?? "organiser",
    hq_country: initial.hq_country ?? "", description: initial.description ?? "",
  } : blank;
  const [f, setF] = useState(fromInitial);
  useEffect(() => { if (open) setF(fromInitial()); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const m = useWsMutation<any, { data: { id: string } }>(initial?.id ? "PATCH" : "POST", initial?.id ? `/organisers/${initial.id}` : "/organisers", {
    onSuccess: (r) => { onClose(); onSaved(r.data.id); },
  });
  const fe = m.error?.fieldErrors ?? {};
  return (
    <Dialog open={open} onClose={onClose} title={initial?.id ? "Edit competitor" : "New competitor"} size="lg"
      footer={<><Button onClick={onClose}>Cancel</Button>
        <Button variant="primary" loading={m.isPending} disabled={!f.name.trim()} onClick={() => m.mutate({
          name: f.name.trim(), aliases: f.aliases.split(",").map((a) => a.trim()).filter(Boolean), website: f.website || null,
          type: f.type || null, hq_country: f.hq_country || null, description: f.description || null,
        })}>Save</Button></>}>
      <div className="grid gap-3 sm:grid-cols-2">
        {m.error && !Object.keys(fe).length && <div className="sm:col-span-2"><Notice tone="danger">{m.error.message}</Notice></div>}
        <Field label="Name" htmlFor="of-name" required error={fe.name}><Input id="of-name" value={f.name} maxLength={200} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="Aliases" htmlFor="of-aliases" hint="Comma-separated" error={fe.aliases}><Input id="of-aliases" value={f.aliases} onChange={(e) => setF({ ...f, aliases: e.target.value })} /></Field>
        <Field label="Website" htmlFor="of-web" error={fe.website}><Input id="of-web" type="url" placeholder="https://" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} /></Field>
        <Field label="Type" htmlFor="of-type"><Select id="of-type" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>
          <option value="organiser">Organiser</option><option value="association">Association</option><option value="venue_operator">Venue operator</option><option value="media">Media</option></Select></Field>
        <Field label="HQ country" htmlFor="of-hq"><Select id="of-hq" value={f.hq_country} onChange={(e) => setF({ ...f, hq_country: e.target.value })}>
          <option value="">Unknown</option>{COUNTRY_OPTIONS.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</Select></Field>
        <div className="sm:col-span-2"><Field label="Description" htmlFor="of-desc"><Textarea id="of-desc" value={f.description} maxLength={2000} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field></div>
      </div>
    </Dialog>
  );
}
