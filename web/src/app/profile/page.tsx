"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AppNav } from "@/components/ui/AppNav";
import { AppShell, Banner } from "@/components/ui/Shell";
import { type AgentField, useAgentSurface } from "@/components/voice/VoiceProvider";
import type { Contact, Profile } from "@/lib/careTypes";
import { api } from "@/lib/runtime";
import { cn } from "@/lib/utils";

const LANGS = ["hi-IN", "en-IN", "kn-IN", "ta-IN", "te-IN", "mr-IN", "bn-IN", "gu-IN", "ml-IN", "pa-IN"];

/**
 * Her profile, medicines and family contacts — the onboarding form a hospital
 * or a child would normally type in. Say it instead: "Rahul ka number 98450
 * 12345 hai", "add Telmisartan 40 at 9 pm", "save".
 */
export default function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [newMed, setNewMed] = useState({ name: "", time: "" });
  const [dirty, setDirty] = useState(false);
  const [note, setNote] = useState<{ tone: "ok" | "alert"; text: string } | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    api<{ profile: Profile; contacts: Contact[] }>("/api/household")
      .then((h) => {
        setProfile(h.profile);
        setContacts(h.contacts);
      })
      .catch((e: Error) => setNote({ tone: "alert", text: e.message }));
  }, []);

  const save = useCallback(async () => {
    if (!profile) return;
    try {
      const saved = await api<Profile>("/api/household/profile", { method: "PUT", body: profile });
      const savedContacts = await api<Contact[]>("/api/household/contacts", { method: "PUT", body: { contacts } });
      setProfile(saved);
      setContacts(savedContacts);
      setDirty(false);
      setNote({ tone: "ok", text: "Saved. Tomorrow's check-in form uses these medicines and conditions." });
    } catch (e) {
      setNote({ tone: "alert", text: (e as Error).message });
    }
  }, [profile, contacts]);

  const addMed = useCallback(
    (name = newMed.name, time = newMed.time) => {
      if (!profile || !name.trim()) return;
      const t = /^\d{1,2}:\d{2}$/.test(time.trim()) ? time.trim().padStart(5, "0") : "08:00";
      setProfile({ ...profile, medications: [...profile.medications, { id: "", name: name.trim(), time: t }] });
      setNewMed({ name: "", time: "" });
      setDirty(true);
    },
    [profile, newMed]
  );

  const setField = useCallback(
    (id: string, value: string | number) => {
      if (!profile) return;
      const v = String(value);
      setDirty(true);
      setFlash(id);
      window.setTimeout(() => setFlash((f) => (f === id ? null : f)), 1400);
      if (id === "conditions") return setProfile({ ...profile, conditions: v.split(/[,;]/).map((s) => s.trim()).filter(Boolean) });
      if (id === "age") return setProfile({ ...profile, age: Number(v) });
      if (["full_name", "name", "address", "language", "doctor", "phone", "notes"].includes(id)) return setProfile({ ...profile, [id]: v });
      const med = /^med_(\d+)_(name|time)$/.exec(id);
      if (med) {
        const i = Number(med[1]);
        return setProfile({ ...profile, medications: profile.medications.map((m, j) => (j === i ? { ...m, [med[2]!]: v } : m)) });
      }
      if (id === "new_med_name") return setNewMed((n) => ({ ...n, name: v }));
      if (id === "new_med_time") return setNewMed((n) => ({ ...n, time: v }));
      const c = /^contact_(.+)_(phone|name)$/.exec(id);
      if (c) setContacts((cs) => cs.map((x) => (x.id === c[1] ? { ...x, [c[2]!]: v } : x)));
    },
    [profile]
  );

  useAgentSurface(
    useMemo(() => {
      if (!profile) return null;
      const fields: AgentField[] = [
        { id: "full_name", label: "Full name", type: "text", value: profile.full_name },
        { id: "name", label: "What she is called (e.g. Amma)", type: "text", value: profile.name },
        { id: "age", label: "Age", type: "number", min: 40, max: 110, value: profile.age },
        { id: "address", label: "Home address", type: "text", value: profile.address },
        { id: "language", label: "Language", type: "choice", options: LANGS, value: profile.language },
        { id: "conditions", label: "Conditions (comma separated)", type: "text", value: profile.conditions.join(", ") },
        { id: "doctor", label: "Doctor", type: "text", value: profile.doctor ?? "" },
        { id: "phone", label: "Her own phone number", type: "text", value: profile.phone ?? "" },
        ...profile.medications.flatMap((m, i) => [
          { id: `med_${i}_name`, label: `Medicine ${i + 1} name`, type: "text" as const, value: m.name },
          { id: `med_${i}_time`, label: `Medicine ${i + 1} time (HH:MM, 24h)`, type: "text" as const, value: m.time },
        ]),
        { id: "new_med_name", label: "New medicine name (then click add_medicine)", type: "text", value: newMed.name },
        { id: "new_med_time", label: "New medicine time (HH:MM, 24h)", type: "text", value: newMed.time },
        ...contacts.flatMap((c) => [
          { id: `contact_${c.id}_phone`, label: `${c.name} (${c.relation}) phone`, type: "text" as const, value: c.phone },
        ]),
      ];
      return {
        title: "Profile, medicines and family contacts form",
        summary: `${dirty ? "Unsaved changes." : "Saved."} Fill fields from what is said, then click save_profile.`,
        fields,
        actions: [
          { id: "add_medicine", label: "Add the new medicine to the list" },
          ...profile.medications.map((m, i) => ({ id: `remove_med_${i}`, label: `Remove ${m.name} ${m.time}` })),
          { id: "save_profile", label: "Save the profile and contacts" },
        ],
        onSetField: setField,
        onClick: (id: string) => {
          if (id === "save_profile") void save();
          if (id === "add_medicine") addMed();
          const rm = /^remove_med_(\d+)$/.exec(id);
          if (rm) {
            setProfile({ ...profile, medications: profile.medications.filter((_, j) => j !== Number(rm[1])) });
            setDirty(true);
          }
        },
      };
    }, [profile, contacts, newMed, dirty, setField, save, addMed])
  );

  if (!profile) {
    return (
      <AppShell>
        <AppNav />
        {note ? <Banner tone="alert">{note.text}</Banner> : <div className="panel p-8 text-center text-ink-faint">Loading…</div>}
      </AppShell>
    );
  }

  const input = (id: string, value: string | number, opts?: { type?: string; placeholder?: string }) => (
    <input
      data-agent-id={id}
      className={cn("field", flash === id && "field-filled")}
      type={opts?.type ?? "text"}
      value={value}
      placeholder={opts?.placeholder}
      onChange={(e) => setField(id, e.target.value)}
    />
  );

  return (
    <AppShell>
      <AppNav />
      <section>
        <p className="eyebrow m-0 text-alert">Set up by voice</p>
        <h1 className="display m-0 mt-2 text-[clamp(1.7rem,3.6vw,2.4rem)] text-ink">Her profile</h1>
        <p className="m-0 mt-2 max-w-[60ch] text-ink-soft">
          No typing needed. Say <em>“Rahul ka number 98450 12345 hai”</em>, <em>“add Telmisartan 40 mg at 9 pm”</em>, then <em>“save”</em>.
        </p>
      </section>

      {note && <Banner tone={note.tone}>{note.text}</Banner>}

      <div className="grid gap-5 lg:grid-cols-2">
        <section className="panel flex flex-col gap-3 p-5">
          <h2 className="eyebrow m-0 text-ink-faint">About her</h2>
          <label className="eyebrow-sm text-ink-faint">Full name{input("full_name", profile.full_name)}</label>
          <div className="grid grid-cols-2 gap-3">
            <label className="eyebrow-sm text-ink-faint">Called{input("name", profile.name)}</label>
            <label className="eyebrow-sm text-ink-faint">Age{input("age", profile.age, { type: "number" })}</label>
          </div>
          <label className="eyebrow-sm text-ink-faint">Address{input("address", profile.address)}</label>
          <div className="grid grid-cols-2 gap-3">
            <label className="eyebrow-sm text-ink-faint">
              Language
              <select data-agent-id="language" className="field" value={profile.language} onChange={(e) => setField("language", e.target.value)}>
                {LANGS.map((l) => (
                  <option key={l}>{l}</option>
                ))}
              </select>
            </label>
            <label className="eyebrow-sm text-ink-faint">Her phone{input("phone", profile.phone ?? "", { placeholder: "+91…" })}</label>
          </div>
          <label className="eyebrow-sm text-ink-faint">Conditions{input("conditions", profile.conditions.join(", "))}</label>
          <label className="eyebrow-sm text-ink-faint">Doctor{input("doctor", profile.doctor ?? "")}</label>
        </section>

        <section className="panel flex flex-col gap-3 p-5">
          <h2 className="eyebrow m-0 text-ink-faint">Medicines</h2>
          {profile.medications.map((m, i) => (
            <div key={`${m.id}-${i}`} className="grid grid-cols-[1fr_96px_auto] items-center gap-2">
              {input(`med_${i}_name`, m.name)}
              {input(`med_${i}_time`, m.time, { placeholder: "08:00" })}
              <button
                type="button"
                data-agent-id={`remove_med_${i}`}
                className="text-ink-faint"
                aria-label={`Remove ${m.name}`}
                onClick={() => {
                  setProfile({ ...profile, medications: profile.medications.filter((_, j) => j !== i) });
                  setDirty(true);
                }}
              >
                ×
              </button>
            </div>
          ))}
          <div className="grid grid-cols-[1fr_96px_auto] items-center gap-2 border-t border-line pt-3">
            {input("new_med_name", newMed.name, { placeholder: "New medicine" })}
            {input("new_med_time", newMed.time, { placeholder: "21:00" })}
            <button type="button" data-agent-id="add_medicine" className="btn btn-ghost" onClick={() => addMed()}>
              Add
            </button>
          </div>

          <h2 className="eyebrow m-0 mt-3 text-ink-faint">Who to call (in this order)</h2>
          {contacts.map((c, i) => (
            <div key={c.id} className="grid grid-cols-[1fr_1.2fr] items-center gap-2">
              <div className="text-[0.92rem] text-ink">
                {c.role === "doctor" ? "Doctor:" : `${i + 1}.`} {c.name} <span className="text-ink-faint">· {c.relation}</span>
              </div>
              {input(`contact_${c.id}_phone`, c.phone, { placeholder: "+91 98…" })}
            </div>
          ))}
        </section>
      </div>

      <div>
        <button type="button" data-agent-id="save_profile" className="btn btn-primary btn-lg" disabled={!dirty} onClick={() => void save()}>
          Save profile
        </button>
      </div>
    </AppShell>
  );
}
