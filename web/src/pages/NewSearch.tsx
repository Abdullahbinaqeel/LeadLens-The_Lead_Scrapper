import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus, X } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api, ApiError, messageOf } from "../api";
import { Field, Notice, useTitle } from "../ui";

const MAX_CITIES = 5;

export default function NewSearch() {
  useTitle("New search");
  const go = useNavigate(), client = useQueryClient();
  const [form, setForm] = useState({ category: "", keywords: "", count: "20" });
  const [cities, setCities] = useState<string[]>([]), [city, setCity] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const set = (k: string, v: string) => { setForm({ ...form, [k]: v }); setErrors({ ...errors, [k]: "" }); };

  const badCity = (v: string) => v.split(",").filter((p) => p.trim()).length < 2 ? "Enter a city and a state or country, for example Houston, Texas." : "";
  const add = () => {
    const v = city.trim(), e = badCity(v);
    if (e) { setErrors({ ...errors, location: e }); return; }
    if (!cities.some((c) => c.toLowerCase() === v.toLowerCase())) setCities([...cities, v]);
    setCity(""); setErrors({ ...errors, location: "" });
  };

  const submit = useMutation({
    mutationFn: async (all: string[]) => {
      const ids: string[] = [];
      for (const location of all) {
        const r = await api<{ request_id: string }>("/lead-requests", "POST",
          { category: form.category, location, keywords: form.keywords.trim() || null, lead_count: Number(form.count) });
        ids.push(r.request_id);
        setCities((c) => c.filter((x) => x !== location)); // a retry must not create the same search twice
        if (location === city.trim()) setCity("");
      }
      return ids;
    },
    onSuccess: (ids) => go(ids.length === 1 ? `/app/searches/${ids[0]}` : "/app"),
    onError: (e) => { if (e instanceof ApiError) setErrors({ ...e.fields, count: e.fields.lead_count ?? "" }); },
    onSettled: () => { client.invalidateQueries({ queryKey: ["requests"] }); client.invalidateQueries({ queryKey: ["overview"] }); },
  });

  const check = (e: React.FormEvent) => {
    e.preventDefault();
    const pending = city.trim(), all = pending ? [...cities.filter((c) => c !== pending), pending] : cities, n = Number(form.count);
    const found: Record<string, string> = {};
    if (form.category.trim().length < 2) found.category = "Enter a business category, for example gyms.";
    if (pending && badCity(pending)) found.location = badCity(pending);
    else if (!all.length) found.location = "Enter a location, for example Houston, Texas.";
    else if (all.length > MAX_CITIES) found.location = `Use up to ${MAX_CITIES} cities at a time.`;
    if (!Number.isInteger(n) || n < 1 || n > 50) found.count = "Enter a whole number from 1 to 50.";
    setErrors(found);
    if (Object.keys(found).length) document.getElementById(Object.keys(found)[0])?.focus();
    else submit.mutate(all);
  };
  const shown = Object.values(errors).filter(Boolean);

  return (
    <div className="page narrow">
      <div className="head"><div><h1>New search</h1><p>Each city runs as its own search, one after another.</p></div></div>
      <form className="stack" onSubmit={check} noValidate>
        {shown.length > 0 && <Notice tone="bad">{shown.length === 1 ? "One field needs a change." : `${shown.length} fields need a change.`}</Notice>}
        {submit.error && !shown.length && <Notice tone="bad">{messageOf(submit.error)}</Notice>}
        <Field id="category" label="Type of business" error={errors.category}>{(p) => <input {...p} className="input" maxLength={120} placeholder="Gyms" autoFocus
          value={form.category} onChange={(e) => set("category", e.target.value)} />}</Field>
        <Field id="location" label="City" error={errors.location} hint="Include the state or country. Add up to five cities.">{(p) => (
          <div style={{ display: "grid", gap: 10 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <input {...p} className="input" maxLength={200} placeholder="Houston, Texas" value={city}
                onChange={(e) => { setCity(e.target.value); setErrors({ ...errors, location: "" }); }}
                onKeyDown={(e) => { if (e.key === "Enter" && city.trim()) { e.preventDefault(); add(); } }} />
              <button type="button" className="btn btn-plain" onClick={add} disabled={!city.trim() || cities.length >= MAX_CITIES}><Plus />Add city</button>
            </div>
            {cities.length > 0 && <div className="chips">{cities.map((c) => <span className="chip" key={c}>{c}
              <button type="button" aria-label={`Remove ${c}`} onClick={() => setCities(cities.filter((x) => x !== c))}><X /></button></span>)}</div>}
          </div>)}</Field>
        <Field id="keywords" label="Keywords" optional hint="Narrows the search, for example 24 hour or women only.">{(p) => <input {...p} className="input" maxLength={120}
          value={form.keywords} onChange={(e) => set("keywords", e.target.value)} />}</Field>
        <Field id="count" label="Leads per city" error={errors.count} hint="From 1 to 50. Each lead takes about five seconds to read.">{(p) => <input {...p} className="input num" type="number" min={1} max={50}
          style={{ maxWidth: 120 }} value={form.count} onChange={(e) => set("count", e.target.value)} />}</Field>
        <Notice>A Chrome window opens on this computer while listings are read. Leave it open. It closes by itself.</Notice>
        <div><button className="btn btn-primary" disabled={submit.isPending}>{submit.isPending ? "Starting" : "Start search"}</button></div>
      </form>
    </div>
  );
}
