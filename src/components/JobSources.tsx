import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axiosInstance from "@/api/axios";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertTriangle, ArrowLeft, ExternalLink, Pause, Pencil, Play, Plus, RefreshCw, Trash2 } from "lucide-react";
import { JobSource, JobSourceHealth, JobSourceKind } from "@/types/job";
import { DroppedAdverts } from "@/components/DroppedAdverts";

const message = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Africa/Nairobi",
});

const HEALTH: Record<JobSourceHealth, { label: string; className: string }> = {
  working: { label: "Working", className: "bg-green-100 text-green-800 hover:bg-green-100" },
  last_failed: { label: "Last run failed", className: "bg-amber-100 text-amber-800 hover:bg-amber-100" },
  failing: { label: "Failing", className: "bg-red-100 text-red-800 hover:bg-red-100" },
  paused: { label: "Paused", className: "bg-gray-100 text-gray-700 hover:bg-gray-100" },
  not_run: { label: "Not read yet", className: "bg-blue-50 text-blue-800 hover:bg-blue-50" },
};

/** What to type in the address box for each kind of source. */
const ADDRESS_HELP: Record<JobSourceKind, { label: string; placeholder: string; help: string }> = {
  greenhouse: { label: "Board name", placeholder: "oneacrefund", help: "The name in the board's address, e.g. oneacrefund from boards.greenhouse.io/oneacrefund." },
  lever: { label: "Board name", placeholder: "acme", help: "The name in the board's address, e.g. acme from jobs.lever.co/acme." },
  workable: { label: "Board name", placeholder: "acme", help: "The name in the board's address, e.g. acme from apply.workable.com/acme." },
  reliefweb: { label: "Country code", placeholder: "ken", help: "Three letters, e.g. ken for Kenya. Early-career jobs only." },
  careers_page: { label: "Careers page address", placeholder: "https://", help: "The page that lists the employer's openings. Pages built in the browser, or that only link to a separate recruitment site, find nothing: add the recruitment site instead." },
  feed: { label: "Feed address", placeholder: "https://", help: "The address of a job board's RSS or Atom feed, often linked as \"RSS\" or \"XML feed\". Feeds are read every two hours. Check that the board offers the feed for others to use." },
};

interface Form { kind: JobSourceKind | ""; name: string; address: string; employer: string; linkPattern: string; kenyaOnly: boolean }
const EMPTY: Form = { kind: "", name: "", address: "", employer: "", linkPattern: "", kenyaOnly: false };

/** Where job adverts are collected from each morning, for administrators to add, pause and remove. */
interface RunResult {
  found: number;
  /** New or changed adverts passed on, including those waiting for the AI check. */
  passedOn: number;
  waitingForCheck?: number;
  /** Adverts the employer took down, whether or not they had a listing, and what happened to those that did. */
  takenDown?: number;
  listingsClosed?: number;
  listingsRejected?: number;
  error: string | null;
}

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** What reading a source just did, for the message after "Read now". */
const describeRun = (result: RunResult) => {
  const checking = result.waitingForCheck ?? 0;
  const forReview = result.passedOn - checking;
  const parts: string[] = [];
  if (forReview) parts.push(`${count(forReview, "advert")} new or changed, now in Jobs for review.`);
  if (checking) parts.push(`${count(checking, "new advert")} to be checked automatically first. They reach Jobs once that's done, which can take up to a day.`);
  if (!result.passedOn) parts.push("Nothing new to review.");
  if (result.takenDown) {
    const closed = result.listingsClosed ?? 0;
    const rejected = result.listingsRejected ?? 0;
    const ended = [
      closed ? `${count(closed, "live listing")} closed` : "",
      rejected ? `${count(rejected, "listing")} waiting for review ${rejected === 1 ? "was" : "were"} rejected` : "",
    ].filter(Boolean);
    parts.push(`${count(result.takenDown, "advert")} taken down by the employer${ended.length ? `: ${ended.join(" and ")}.` : ", none of them listed."}`);
  }
  return parts.join(" ");
};

export const JobSources = () => {
  const { toast } = useToast();
  const [sources, setSources] = useState<JobSource[] | null>(null);
  const [kinds, setKinds] = useState<{ value: JobSourceKind; label: string }[]>([]);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<JobSource | "new" | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [removing, setRemoving] = useState<JobSource | null>(null);

  const load = useCallback(async () => {
    try {
      const { data } = await axiosInstance.get("/jobs/admin/sources");
      setSources(data.data.sources);
      setKinds(data.data.kinds);
      setFailed(false);
    } catch (error) {
      setFailed(true);
      toast({ title: "Couldn't load the sources", description: message(error, "Try again in a moment."), variant: "destructive" });
    }
  }, [toast]);

  useEffect(() => { load(); }, [load]);

  const act = async (key: string, run: () => Promise<unknown>, done: string, after?: () => void) => {
    setBusy(key);
    try {
      await run();
      toast({ title: done });
      after?.();
    } catch (error) {
      toast({ title: "That didn't work", description: message(error, "Try again in a moment."), variant: "destructive" });
    } finally {
      setBusy(null);
      await load();
    }
  };

  const runNow = async (source: JobSource) => {
    setBusy(`run-${source.id}`);
    try {
      const { data } = await axiosInstance.post(`/jobs/admin/sources/${source.id}/run`);
      const result = data.data as RunResult;
      if (result.error) toast({ title: `${source.name} couldn't be read`, description: result.error, variant: "destructive" });
      else toast({ title: `${source.name}: ${count(result.found, "advert")} found`, description: describeRun(result) });
    } catch (error) {
      toast({ title: "That didn't work", description: message(error, "Try again in a moment."), variant: "destructive" });
    } finally {
      setBusy(null);
      await load();
    }
  };

  const setStatus = (source: JobSource, status: "active" | "paused") =>
    act(`status-${source.id}`, () => axiosInstance.put(`/jobs/admin/sources/${source.id}`, { status }),
      status === "paused" ? `${source.name} paused` : `${source.name} will be read again`);

  const startAdd = () => { setForm(EMPTY); setEditing("new"); };
  const startEdit = (source: JobSource) => {
    setForm({
      kind: source.kind, name: source.name, address: source.address, employer: source.employer ?? "",
      linkPattern: source.options.link_pattern ?? "", kenyaOnly: !!source.options.kenya_only,
    });
    setEditing(source);
  };

  const save = () => {
    if (!editing || !form.kind) return;
    const body = {
      name: form.name.trim(), address: form.address.trim(), employer: form.employer.trim() || null,
      options: form.kind === "careers_page" && form.linkPattern.trim() ? { link_pattern: form.linkPattern.trim() }
        : form.kind === "feed" && form.kenyaOnly ? { kenya_only: true } : {},
    };
    const when = form.kind === "feed" ? "within two hours" : "tomorrow morning";
    return editing === "new"
      ? act("save", () => axiosInstance.post("/jobs/admin/sources", { ...body, kind: form.kind }),
        `${body.name} added. It will be read ${when}, or use Read now.`, () => setEditing(null))
      : act("save", () => axiosInstance.put(`/jobs/admin/sources/${editing.id}`, body), `${body.name} updated`, () => setEditing(null));
  };

  const remove = () => removing &&
    act("remove", () => axiosInstance.delete(`/jobs/admin/sources/${removing.id}`), `${removing.name} removed`, () => setRemoving(null));

  const failing = sources?.filter((s) => s.health === "failing") ?? [];
  const help = form.kind ? ADDRESS_HELP[form.kind] : null;

  return (
    <div className="space-y-6">
      <Link to="/jobs" className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-green-700">
        <ArrowLeft className="h-4 w-4" />Jobs
      </Link>
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Job sources</h1>
          <p className="max-w-2xl text-gray-500">
            Where new adverts are collected from every morning. New ones wait for review in Jobs, after senior roles,
            roles outside Kenya and closed adverts are left out. Those left out are listed below.
          </p>
        </div>
        <Button onClick={startAdd}><Plus className="mr-1 h-4 w-4" />Add a source</Button>
      </div>

      {failing.length > 0 && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="flex items-start gap-2 p-4 text-sm text-red-900">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              {failing.length === 1 ? `${failing[0].name} hasn't` : `${failing.length} sources haven't`} been read for the last
              3 runs or more. Check the reason below; fix the address, pause it, or remove it.
            </p>
          </CardContent>
        </Card>
      )}

      {!sources && !failed && <p className="text-gray-500">Loading sources…</p>}
      {failed && !sources && (
        <Card><CardContent className="space-y-3 p-6"><p className="text-gray-700">The sources couldn't be loaded.</p><Button variant="outline" onClick={load}>Try again</Button></CardContent></Card>
      )}
      {sources && sources.length === 0 && (
        <Card><CardContent className="p-6 text-gray-500">No sources yet. Add the employers whose openings should be collected.</CardContent></Card>
      )}

      {sources && sources.length > 0 && (
        <Card>
          <CardContent className="divide-y p-0">
            {sources.map((source) => (
              <div key={source.id} className="grid gap-3 px-6 py-4 lg:grid-cols-[1fr_auto] lg:items-center">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-gray-900">{source.name}</p>
                    <Badge className={HEALTH[source.health].className}>{HEALTH[source.health].label}</Badge>
                  </div>
                  <p className="flex flex-wrap items-center gap-x-1 text-sm text-gray-600">
                    {source.kindLabel} ·{" "}
                    {source.kind === "careers_page" || source.kind === "feed"
                      ? <a href={source.address} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 truncate text-green-700 hover:underline">{source.address.replace(/^https?:\/\/(www\.)?/, "")}<ExternalLink className="h-3.5 w-3.5 shrink-0" /></a>
                      : <span className="font-mono text-xs">{source.address}</span>}
                    {source.employer && source.employer !== source.name && <span>· listed as {source.employer}</span>}
                    {source.options.link_pattern && <span>· adverts under <span className="font-mono text-xs">{source.options.link_pattern}</span></span>}
                    {source.options.kenya_only && <span>· all in Kenya</span>}
                  </p>
                  {(source.lastSuccessAt || source.lastRunAt) && (
                    <p className="text-xs text-gray-500">
                      {source.lastSuccessAt
                        ? `Last read ${when(source.lastSuccessAt)}: ${source.lastFound === 1 ? "1 advert" : `${source.lastFound ?? 0} adverts`}, ${source.lastNew ?? 0} new or changed`
                        : "Never read successfully"}
                    </p>
                  )}
                  {source.failures > 0 && source.lastError && (
                    <p className="text-sm text-red-700">
                      {source.failures === 1 ? "The last run" : `The last ${source.failures} runs`} failed{source.lastRunAt && ` (latest ${when(source.lastRunAt)})`}: {source.lastError}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => runNow(source)} disabled={busy === `run-${source.id}`}>
                    <RefreshCw className={`mr-1 h-4 w-4 ${busy === `run-${source.id}` ? "animate-spin" : ""}`} />
                    {busy === `run-${source.id}` ? "Reading…" : "Read now"}
                  </Button>
                  {source.status === "active"
                    ? <Button size="sm" variant="outline" onClick={() => setStatus(source, "paused")} disabled={busy === `status-${source.id}`}><Pause className="mr-1 h-4 w-4" />Pause</Button>
                    : <Button size="sm" variant="outline" onClick={() => setStatus(source, "active")} disabled={busy === `status-${source.id}`}><Play className="mr-1 h-4 w-4" />Resume</Button>}
                  <Button size="sm" variant="ghost" onClick={() => startEdit(source)}><Pencil className="mr-1 h-4 w-4" />Edit</Button>
                  <Button size="sm" variant="ghost" className="text-red-700 hover:bg-red-50 hover:text-red-800" onClick={() => setRemoving(source)}><Trash2 className="mr-1 h-4 w-4" />Remove</Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {sources && <DroppedAdverts sources={sources} />}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Add a source" : `Edit ${editing && editing.name}`}</DialogTitle>
            <DialogDescription>Only add employers whose terms allow their adverts to be shown elsewhere.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="source-kind">Kind</Label>
              <Select value={form.kind} onValueChange={(v) => setForm({ ...form, kind: v as JobSourceKind })} disabled={editing !== "new"}>
                <SelectTrigger id="source-kind"><SelectValue placeholder="Choose a kind" /></SelectTrigger>
                <SelectContent>{kinds.map((k) => <SelectItem key={k.value} value={k.value}>{k.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="source-name">Name</Label>
              <Input id="source-name" value={form.name} maxLength={64} placeholder="Co-operative Bank" onChange={(e) => setForm({ ...form, name: e.target.value })} />
              <p className="text-xs text-gray-500">Shown on each listing as where it came from.</p>
            </div>
            {help && (
              <div className="space-y-1.5">
                <Label htmlFor="source-address">{help.label}</Label>
                <Input id="source-address" value={form.address} placeholder={help.placeholder} onChange={(e) => setForm({ ...form, address: e.target.value })} />
                <p className="text-xs text-gray-500">{help.help}</p>
              </div>
            )}
            {form.kind && form.kind !== "reliefweb" && (
              <div className="space-y-1.5">
                <Label htmlFor="source-employer">Employer</Label>
                <Input id="source-employer" value={form.employer} maxLength={128} placeholder="Co-operative Bank of Kenya" onChange={(e) => setForm({ ...form, employer: e.target.value })} />
                <p className="text-xs text-gray-500">
                  {form.kind === "feed"
                    ? "Only for adverts that don't name their own employer. Leave empty to use the name above."
                    : "The employer named on its listings. Leave empty to use the name above."}
                </p>
              </div>
            )}
            {form.kind === "feed" && (
              <div className="flex items-start gap-2">
                <Checkbox id="source-kenya" checked={form.kenyaOnly} className="mt-0.5" onCheckedChange={(checked) => setForm({ ...form, kenyaOnly: checked === true })} />
                <div className="space-y-1">
                  <Label htmlFor="source-kenya">All its jobs are in Kenya</Label>
                  <p className="text-xs text-gray-500">
                    For a Kenyan job board. Otherwise adverts that don't name a town in Kenya are left out as being elsewhere.
                  </p>
                </div>
              </div>
            )}
            {form.kind === "careers_page" && (
              <div className="space-y-1.5">
                <Label htmlFor="source-pattern">Advert addresses contain (optional)</Label>
                <Input id="source-pattern" value={form.linkPattern} maxLength={200} placeholder="/vacancies/" onChange={(e) => setForm({ ...form, linkPattern: e.target.value })} />
                <p className="text-xs text-gray-500">
                  Without this, only links naming a student role (internship, attachment, graduate, trainee…) are collected.
                  If the employer's adverts have plain titles, give a part of the address they all share.
                </p>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={save} disabled={busy === "save" || !form.kind || !form.name.trim() || !form.address.trim()}>
              {editing === "new" ? "Add source" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!removing} onOpenChange={(o) => !o && setRemoving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove {removing?.name}?</DialogTitle>
            <DialogDescription>
              It won't be read again. Listings it already found stay as they are, and still say where they came from.
              To stop reading it for a while instead, pause it.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRemoving(null)}>Cancel</Button>
            <Button variant="destructive" onClick={remove} disabled={busy === "remove"}>Remove</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
