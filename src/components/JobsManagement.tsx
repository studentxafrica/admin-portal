import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import axiosInstance from "@/api/axios";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { AlertTriangle, BarChart3, Check, ChevronDown, ChevronUp, ExternalLink, Flag, Pencil, Plus, Rss, RotateCcw, Search, X } from "lucide-react";
import { JOB_STATUSES, JOB_TYPES, JobListing, JobListingInput, JobReport, JobStatus, JobWeek } from "@/types/job";

const PER_PAGE = 20;
const YEARS = [1, 2, 3, 4, 5, 6];
const REJECTION_REASONS = [
  "Asks students to pay a fee",
  "Not the employer's own advert",
  "Doesn't suit students or recent graduates",
  "The deadline has passed",
  "Already listed",
];

/** Which listings are shown: one status, those with reports to look at, or all. */
type View = JobStatus | "all" | "reported";

interface Page {
  listings: JobListing[];
  counts: Record<JobStatus | "reported", number>;
  pagination: { page: number; pages: number; total: number };
}

interface Form {
  employer: string; title: string; type: string; location: string; remote: boolean;
  paid: "yes" | "no" | "unknown"; deadline: string; summary: string; courses: string; years: number[];
  applyUrl: string; sourceUrl: string;
}

const EMPTY_FORM: Form = {
  employer: "", title: "", type: "", location: "", remote: false, paid: "unknown", deadline: "",
  summary: "", courses: "", years: [], applyUrl: "", sourceUrl: "",
};

const message = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
const typeLabel = (type: string | null) => JOB_TYPES.find((t) => t.value === type)?.label ?? "Type not set";
const statusLabel = (status: JobStatus) => JOB_STATUSES.find((s) => s.value === status)?.label ?? status;
const viewLabel = (view: View) => view === "all" ? "" : view === "reported" ? "reported " : `${statusLabel(view).toLowerCase()} `;
const plural = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-GB")} ${n === 1 ? one : many}`;
const day = (iso: string) => new Date(iso.length === 10 ? `${iso}T12:00:00+03:00` : iso)
  .toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Nairobi" });
/** Today in Kenya, as YYYY-MM-DD, which is what deadlines are compared with. */
const todayInKenya = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Nairobi" }).format(new Date());
const person = (who: string | null) => (who ?? "").replace(/^admin:/, "");
/** " by tim", or " automatically" for what the daily run did by itself. */
const by = (who: string | null) => (who === "automatic" ? " automatically" : who ? ` by ${person(who)}` : "");
/** The daily check sends a listing back for review after its apply link fails this many days in a row. */
const LINK_FAILURE_DAYS = 3;
const host = (url: string | null) => {
  if (!url) return null;
  try { return new URL(url).hostname.replace(/^www\./, ""); } catch { return url; }
};

/** What a listing still needs before students can be shown it. Mirrors the API's check. */
const missing = (job: JobListing) => [
  !job.type && "type",
  !job.location && !job.remote && "location (or remote)",
  !job.summary && "summary",
  !job.applyUrl && "apply link",
].filter(Boolean) as string[];

const deadlinePassed = (job: JobListing) => !!job.deadline && job.deadline < todayInKenya();

const toForm = (job: JobListing): Form => ({
  employer: job.employer, title: job.title, type: job.type ?? "", location: job.location ?? "", remote: job.remote,
  paid: job.paid === null ? "unknown" : job.paid ? "yes" : "no", deadline: job.deadline ?? "",
  summary: job.summary ?? "", courses: job.courses.join(", "), years: job.years,
  applyUrl: job.applyUrl ?? "", sourceUrl: job.sourceUrl ?? "",
});

const fromForm = (form: Form): JobListingInput => {
  const text = (value: string) => value.trim() || null;
  return {
    employer: form.employer.trim(), title: form.title.trim(), type: (form.type || null) as JobListingInput["type"],
    location: text(form.location), remote: form.remote,
    paid: form.paid === "unknown" ? null : form.paid === "yes", deadline: form.deadline || null,
    summary: text(form.summary),
    courses: form.courses.split(/[,\n]/).map((c) => c.trim()).filter(Boolean),
    years: form.years, applyUrl: text(form.applyUrl),
    // The apply link stands in for the advert when no separate one is given.
    sourceUrl: text(form.sourceUrl) ?? text(form.applyUrl),
  };
};

/** Jobs: review listings before students see them, and add good ones found by hand. */
export const JobsManagement = () => {
  const { toast } = useToast();
  const [status, setStatus] = useState<View>("pending");
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [pageNumber, setPageNumber] = useState(1);
  const [page, setPage] = useState<Page | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);

  const [editing, setEditing] = useState<JobListing | "new" | null>(null);
  const [form, setForm] = useState<Form>(EMPTY_FORM);
  const [approving, setApproving] = useState<JobListing | null>(null);
  const [ticked, setTicked] = useState<string[]>([]);
  const [rejecting, setRejecting] = useState<JobListing | null>(null);
  const [reason, setReason] = useState("");
  const [closing, setClosing] = useState<JobListing | null>(null);
  const [reportsFor, setReportsFor] = useState<JobListing | null>(null);
  const [reports, setReports] = useState<JobReport[] | null>(null);
  const [weeks, setWeeks] = useState<JobWeek[] | null>(null);
  const [showWeeks, setShowWeeks] = useState(false);
  const [failingSources, setFailingSources] = useState(0);

  // Search a moment after typing stops.
  useEffect(() => {
    const timer = setTimeout(() => { setQuery(search.trim()); setPageNumber(1); }, 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async () => {
    try {
      const { data } = await axiosInstance.get("/jobs/admin/listings", {
        params: {
          status: status === "all" || status === "reported" ? undefined : status,
          reported: status === "reported" ? "true" : undefined,
          search: query || undefined, page: pageNumber, per_page: PER_PAGE,
        },
      });
      setPage(data.data);
      setFailed(false);
    } catch (error) {
      setFailed(true);
      toast({ title: "Couldn't load jobs", description: message(error, "Try again in a moment."), variant: "destructive" });
    }
  }, [status, query, pageNumber, toast]);

  useEffect(() => { load(); }, [load]);

  // How students are using jobs, week by week. Not essential, so a failure just hides it.
  useEffect(() => {
    axiosInstance.get("/jobs/admin/activity", { params: { weeks: 8 } })
      .then(({ data }) => setWeeks(data.data.weeks)).catch(() => setWeeks(null));
    axiosInstance.get("/jobs/admin/sources")
      .then(({ data }) => setFailingSources(data.data.failing)).catch(() => setFailingSources(0));
  }, []);

  const openReports = async (job: JobListing) => {
    setReports(null);
    setReportsFor(job);
    try {
      const { data } = await axiosInstance.get(`/jobs/admin/listings/${job.id}/reports`);
      setReports(data.data);
    } catch (error) {
      setReportsFor(null);
      toast({ title: "Couldn't load the reports", description: message(error, "Try again in a moment."), variant: "destructive" });
    }
  };
  const resolveReports = () => reportsFor &&
    act("resolve", () => axiosInstance.post(`/jobs/admin/listings/${reportsFor.id}/reports/resolve`),
      "Reports marked as dealt with", () => setReportsFor(null));

  const act = async (key: string, run: () => Promise<unknown>, done: string, after?: () => void) => {
    setBusy(key);
    try {
      await run();
      toast({ title: done });
      after?.();
      await load();
    } catch (error) {
      toast({ title: "That didn't work", description: message(error, "Try again in a moment."), variant: "destructive" });
      await load();
    } finally {
      setBusy(null);
    }
  };

  const startAdd = () => { setForm(EMPTY_FORM); setEditing("new"); };
  const startEdit = (job: JobListing) => { setForm(toForm(job)); setEditing(job); };

  const save = async () => {
    if (!editing) return;
    setBusy("save");
    try {
      if (editing === "new") {
        await axiosInstance.post("/jobs/admin/listings", fromForm(form));
        toast({ title: "Added for review", description: "It's in Waiting for review until someone approves it." });
      } else {
        await axiosInstance.put(`/jobs/admin/listings/${editing.id}`, fromForm(form));
        toast({ title: "Listing updated" });
      }
      setEditing(null);
      await load();
    } catch (error) {
      const existingId = (error as { response?: { data?: { existingId?: string } } })?.response?.data?.existingId;
      let description = message(error, "Try again in a moment.");
      if (existingId) {
        try {
          const { data } = await axiosInstance.get(`/jobs/admin/listings/${existingId}`);
          const existing = data.data as JobListing;
          description = `It's already listed as "${existing.title}" at ${existing.employer} (${statusLabel(existing.status).toLowerCase()}).`;
        } catch { /* keep the API's message */ }
      }
      toast({ title: existingId ? "Already added" : "Couldn't save", description, variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const approve = () => approving &&
    act("approve", () => axiosInstance.post(`/jobs/admin/listings/${approving.id}/approve`),
      `${approving.title} is live`, () => setApproving(null));
  const reject = () => rejecting &&
    act("reject", () => axiosInstance.post(`/jobs/admin/listings/${rejecting.id}/reject`, { reason: reason.trim() }),
      `${rejecting.title} rejected`, () => setRejecting(null));
  const close = () => closing &&
    act("close", () => axiosInstance.post(`/jobs/admin/listings/${closing.id}/close`),
      `${closing.title} closed`, () => setClosing(null));
  const reopen = (job: JobListing) =>
    act(`reopen-${job.id}`, () => axiosInstance.post(`/jobs/admin/listings/${job.id}/reopen`),
      `${job.title} is waiting for review again`);

  const chooseStatus = (value: View) => { setStatus(value); setPageNumber(1); };

  const checks = approving ? [
    { id: "link", label: `The apply link goes to ${approving.employer}'s own site or careers page`, detail: host(approving.applyUrl) },
    { id: "fee", label: "The advert doesn't ask students to pay anything, such as an application or training fee" },
    { id: "suits", label: "The role suits students or recent graduates" },
    ...(approving.draftedAutomatically
      ? [{ id: "draft", label: "The details and summary match the advert", detail: "They were drafted automatically, so check each against the original." }]
      : []),
  ] : [];
  const approvalBlockers = approving ? [
    ...(missing(approving).length ? [`Add the ${missing(approving).join(", ")} first.`] : []),
    ...(deadlinePassed(approving) ? ["The deadline has passed."] : []),
  ] : [];

  const total = page ? JOB_STATUSES.reduce((sum, s) => sum + page.counts[s.value], 0) : 0;
  const tabs: { value: View; label: string; count?: number; alert?: boolean }[] = [
    ...JOB_STATUSES.map((s) => ({ value: s.value as View, label: s.label, count: page?.counts[s.value] })),
    { value: "all", label: "All", count: page ? total : undefined },
  ];
  // Reported listings sit next to the review queue, as both need someone to act.
  tabs.splice(1, 0, { value: "reported", label: "Reported", count: page?.counts.reported, alert: !!page?.counts.reported });
  const thisWeek = weeks?.[weeks.length - 1];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-gray-900">Jobs</h1>
          <p className="text-gray-500">New listings wait here until someone approves them. Students only see approved jobs.</p>
        </div>
        <div className="flex gap-2">
          <Button asChild variant="outline"><Link to="/jobs/sources"><Rss className="mr-1 h-4 w-4" />Sources</Link></Button>
          <Button onClick={startAdd}><Plus className="mr-1 h-4 w-4" />Add a job</Button>
        </div>
      </div>

      {failingSources > 0 && (
        <Card className="border-red-200 bg-red-50">
          <CardContent className="flex flex-wrap items-center gap-2 p-4 text-sm text-red-900">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {failingSources === 1
              ? "1 source hasn't been read for several mornings, so its adverts are being missed."
              : `${failingSources} sources haven't been read for several mornings, so their adverts are being missed.`}
            <Link to="/jobs/sources" className="font-medium underline">See sources</Link>
          </CardContent>
        </Card>
      )}

      {thisWeek && (
        <Card>
          <CardContent className="p-5">
            <div className="flex flex-wrap items-center gap-x-8 gap-y-2">
              <p className="flex items-center gap-2 font-medium text-gray-900"><BarChart3 className="h-4 w-4 text-green-600" />This week</p>
              <p className="text-sm text-gray-600"><span className="text-lg font-semibold text-gray-900">{thisWeek.liveListings}</span> live</p>
              <p className="text-sm text-gray-600"><span className="text-lg font-semibold text-gray-900">{thisWeek.views.toLocaleString("en-GB")}</span> views</p>
              <p className="text-sm text-gray-600"><span className="text-lg font-semibold text-gray-900">{thisWeek.applyClicks.toLocaleString("en-GB")}</span> Apply clicks</p>
              <Button size="sm" variant="ghost" className="ml-auto" onClick={() => setShowWeeks((v) => !v)} aria-expanded={showWeeks}>
                Last 8 weeks {showWeeks ? <ChevronUp className="ml-1 h-4 w-4" /> : <ChevronDown className="ml-1 h-4 w-4" />}
              </Button>
            </div>
            {showWeeks && (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-left text-gray-500">
                    <tr><th className="py-2 pr-4 font-medium">Week of</th><th className="pr-4 text-right font-medium">Live listings</th><th className="pr-4 text-right font-medium">Views</th><th className="text-right font-medium">Apply clicks</th></tr>
                  </thead>
                  <tbody>
                    {[...weeks!].reverse().map((w) => (
                      <tr key={w.weekStart} className="border-t">
                        <td className="py-2 pr-4">{day(w.weekStart)}</td>
                        <td className="pr-4 text-right tabular-nums">{w.liveListings}</td>
                        <td className="pr-4 text-right tabular-nums">{w.views.toLocaleString("en-GB")}</td>
                        <td className="text-right tabular-nums">{w.applyClicks.toLocaleString("en-GB")}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="mt-2 text-xs text-gray-500">Weeks run Monday to Sunday. A student viewing the same job again on the same visit counts once. Nobody's views or clicks can be told apart.</p>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        {tabs.map((tab) => (
          <Button key={tab.value} size="sm" variant={status === tab.value ? "default" : "outline"}
            className={status === tab.value ? "bg-green-600 hover:bg-green-700" : ""} onClick={() => chooseStatus(tab.value)}>
            {tab.label}{tab.count !== undefined && (
              <span className={`ml-1.5 ${tab.alert && status !== tab.value ? "rounded-full bg-red-500 px-1.5 text-white" : "opacity-80"}`}>{tab.count}</span>
            )}
          </Button>
        ))}
        <div className="relative ml-auto w-full sm:w-64">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title or employer" className="pl-9" aria-label="Search title or employer" />
        </div>
      </div>

      {!page && !failed && <p className="text-gray-500">Loading jobs…</p>}
      {failed && !page && (
        <Card><CardContent className="space-y-3 p-6"><p className="text-gray-700">Jobs couldn't be loaded.</p><Button variant="outline" onClick={load}>Try again</Button></CardContent></Card>
      )}
      {page && page.listings.length === 0 && (
        <Card><CardContent className="p-6 text-gray-500">
          {query ? `No ${viewLabel(status)}listings match "${query}".`
            : status === "pending" ? "Nothing is waiting for review."
            : status === "reported" ? "No reports to look at." : `No ${viewLabel(status)}listings yet.`}
        </CardContent></Card>
      )}

      {page && page.listings.length > 0 && (
        <Card>
          <CardContent className="divide-y p-0">
            {page.listings.map((job) => {
              const needs = missing(job);
              const passed = deadlinePassed(job);
              return (
                <div key={job.id} className="grid gap-4 px-6 py-5 lg:grid-cols-[1fr_16rem]">
                  <div className="min-w-0 space-y-2">
                    <p className="text-xs text-gray-500">
                      {typeLabel(job.type)} · {job.remote ? (job.location ? `${job.location} or remote` : "Remote") : (job.location ?? "Location not set")}
                      {" · "}{job.paid === null ? "Pay not stated" : job.paid ? "Paid" : "Unpaid"}
                      {" · "}{job.deadline ? <span className={passed ? "font-medium text-red-600" : ""}>{passed ? "Deadline passed" : "Apply by"} {day(job.deadline)}</span> : "No deadline"}
                    </p>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-gray-900">{job.title} <span className="font-normal text-gray-500">· {job.employer}</span></p>
                      {(status === "all" || status === "reported") && <Badge variant={job.status === "live" ? "default" : "outline"}>{statusLabel(job.status)}</Badge>}
                    </div>
                    {job.asksForPayment && (
                      <p className="flex items-center gap-1.5 text-sm font-medium text-red-700"><AlertTriangle className="h-4 w-4 shrink-0" />The advert asks applicants to pay. Adverts that charge students shouldn't go live.</p>
                    )}
                    {job.summary
                      ? <p className="line-clamp-4 whitespace-pre-line text-sm text-gray-700">{job.summary}</p>
                      : <p className="text-sm italic text-gray-400">No summary yet</p>}
                    {(job.courses.length > 0 || job.years.length > 0) && (
                      <p className="text-sm text-gray-600">
                        Who can apply: {job.courses.length > 0 ? job.courses.join(", ") : "any course"}
                        {job.years.length > 0 && `, ${job.years.length === 1 ? "year" : "years"} ${job.years.join(", ")}`}
                      </p>
                    )}
                    {job.status === "pending" && needs.length > 0 && (
                      <p className="flex items-center gap-1.5 text-sm text-amber-700"><AlertTriangle className="h-4 w-4" />Needs {needs.join(", ")} before it can go live</p>
                    )}
                    {job.openReports > 0 && (
                      <button type="button" onClick={() => openReports(job)} className="flex items-center gap-1.5 text-sm font-medium text-red-700 hover:underline">
                        <Flag className="h-4 w-4" />{plural(job.openReports, "report")} from students to look at
                      </button>
                    )}
                    {job.status === "rejected" && job.rejectionReason && (
                      <p className="text-sm text-red-700">Rejected{by(job.rejectedBy)}{job.rejectedAt && ` on ${day(job.rejectedAt)}`}: {job.rejectionReason}</p>
                    )}
                    {job.status === "pending" && job.returnReason && (
                      <p className="flex items-start gap-1.5 text-sm text-amber-700">
                        <RotateCcw className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>Back for review{job.returnedAt && ` since ${day(job.returnedAt)}`}: {job.returnReason}</span>
                      </p>
                    )}
                    {job.status === "closed" && job.closedReason && (
                      <p className="text-sm text-gray-600">Closed{by(job.closedBy)}{job.closedAt && ` on ${day(job.closedAt)}`}: {job.closedReason}</p>
                    )}
                    {job.status === "live" && job.applyLinkProblem && (
                      <p className="flex items-start gap-1.5 text-sm text-amber-700">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                        <span>
                          The apply link hasn't worked since {day(job.applyLinkProblem.since)}: {job.applyLinkProblem.problem}.
                          {" "}If it still fails {job.applyLinkProblem.days >= LINK_FAILURE_DAYS - 1 ? "tomorrow" : `for ${plural(LINK_FAILURE_DAYS - job.applyLinkProblem.days, "more day")}`}, the listing comes off the Jobs tab and back here for review. Fix the link to stop that.
                        </span>
                      </p>
                    )}
                    <p className="text-xs text-gray-500">
                      {job.source === "manual" ? `Added by hand${job.addedBy ? ` by ${person(job.addedBy)}` : ""}` : `Collected from ${job.source}`}
                      {job.addedAt && ` on ${day(job.addedAt)}`}
                      {job.draftedAutomatically && " · details and summary drafted automatically"}
                      {job.approvedAt && ` · approved by ${person(job.approvedBy)} on ${day(job.approvedAt)}`}
                      {job.closedAt && !job.closedReason && ` · closed${by(job.closedBy)} on ${day(job.closedAt)}`}
                    </p>
                    {(job.status === "live" || job.status === "closed") && (
                      <p className="text-xs text-gray-500">{plural(job.views, "view")} · {plural(job.applyClicks, "Apply click")}</p>
                    )}
                  </div>

                  <div className="flex flex-col gap-2 lg:items-stretch">
                    <a href={job.sourceUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-sm font-medium text-green-700 hover:underline">
                      <ExternalLink className="h-4 w-4 shrink-0" /><span className="whitespace-nowrap">Original advert</span><span className="truncate font-normal text-gray-500">{host(job.sourceUrl)}</span>
                    </a>
                    {job.applyUrl && job.applyUrl !== job.sourceUrl && (
                      <a href={job.applyUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-sm font-medium text-green-700 hover:underline">
                        <ExternalLink className="h-4 w-4 shrink-0" /><span className="whitespace-nowrap">Apply link</span><span className="truncate font-normal text-gray-500">{host(job.applyUrl)}</span>
                      </a>
                    )}
                    <div className="mt-1 flex flex-wrap gap-2">
                      {job.status === "pending" && (
                        <>
                          <Button size="sm" onClick={() => { setTicked([]); setApproving(job); }}><Check className="mr-1 h-4 w-4" />Approve</Button>
                          <Button size="sm" variant="outline" onClick={() => { setReason(""); setRejecting(job); }}><X className="mr-1 h-4 w-4" />Reject</Button>
                        </>
                      )}
                      {job.status === "live" && (
                        <Button size="sm" variant="outline" onClick={() => setClosing(job)}>Close</Button>
                      )}
                      {(job.status === "rejected" || job.status === "closed") && (
                        <Button size="sm" variant="outline" onClick={() => reopen(job)} disabled={busy === `reopen-${job.id}`}>
                          <RotateCcw className="mr-1 h-4 w-4" />Send back for review
                        </Button>
                      )}
                      {job.status !== "rejected" && job.status !== "closed" && (
                        <Button size="sm" variant="ghost" onClick={() => startEdit(job)}><Pencil className="mr-1 h-4 w-4" />Edit</Button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </CardContent>
        </Card>
      )}

      {page && page.pagination.pages > 1 && (
        <div className="flex items-center justify-end gap-3 text-sm text-gray-600">
          <span>Page {page.pagination.page} of {page.pagination.pages}</span>
          <Button size="sm" variant="outline" disabled={pageNumber <= 1} onClick={() => setPageNumber((n) => n - 1)}>Previous</Button>
          <Button size="sm" variant="outline" disabled={pageNumber >= page.pagination.pages} onClick={() => setPageNumber((n) => n + 1)}>Next</Button>
        </div>
      )}

      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>{editing === "new" ? "Add a job" : "Edit listing"}</DialogTitle>
            <DialogDescription>
              {editing === "new" ? "It waits for review like every other listing. Only the employer, title and a link are needed to save it."
                : editing && editing.status === "live" ? "Changes show to students straight away." : "Students don't see it until it's approved."}
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5"><Label htmlFor="job-employer">Employer</Label><Input id="job-employer" value={form.employer} maxLength={128} onChange={(e) => setForm({ ...form, employer: e.target.value })} /></div>
            <div className="space-y-1.5"><Label htmlFor="job-title">Title</Label><Input id="job-title" value={form.title} maxLength={200} onChange={(e) => setForm({ ...form, title: e.target.value })} /></div>
            <div className="space-y-1.5">
              <Label htmlFor="job-type">Type</Label>
              <Select value={form.type} onValueChange={(v) => setForm({ ...form, type: v })}>
                <SelectTrigger id="job-type"><SelectValue placeholder="Choose a type" /></SelectTrigger>
                <SelectContent>{JOB_TYPES.map((t) => <SelectItem key={t.value} value={t.value}>{t.label}</SelectItem>)}</SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="job-paid">Pay</Label>
              <Select value={form.paid} onValueChange={(v) => setForm({ ...form, paid: v as Form["paid"] })}>
                <SelectTrigger id="job-paid"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="yes">Paid</SelectItem>
                  <SelectItem value="no">Unpaid</SelectItem>
                  <SelectItem value="unknown">The advert doesn't say</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="job-location">Location</Label>
              <Input id="job-location" value={form.location} maxLength={128} placeholder="Nairobi" onChange={(e) => setForm({ ...form, location: e.target.value })} />
              <div className="flex items-center gap-2 pt-1">
                <Checkbox id="job-remote" checked={form.remote} onCheckedChange={(c) => setForm({ ...form, remote: c === true })} />
                <Label htmlFor="job-remote" className="font-normal">Can be done remotely</Label>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="job-deadline">Last day to apply</Label>
              <Input id="job-deadline" type="date" value={form.deadline} onChange={(e) => setForm({ ...form, deadline: e.target.value })} />
              <p className="text-xs text-gray-500">Leave empty if the advert gives no deadline.</p>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="job-summary">Summary</Label>
              <Textarea id="job-summary" rows={5} maxLength={5000} value={form.summary} placeholder="What the role involves, in a few sentences students can scan." onChange={(e) => setForm({ ...form, summary: e.target.value })} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="job-courses">Courses that can apply</Label>
              <Input id="job-courses" value={form.courses} placeholder="Computer Science, Information Technology" onChange={(e) => setForm({ ...form, courses: e.target.value })} />
              <p className="text-xs text-gray-500">Separate them with commas. Leave empty if any course can apply.</p>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label>Years of study that can apply</Label>
              <div className="flex flex-wrap gap-4">
                {YEARS.map((y) => (
                  <div key={y} className="flex items-center gap-2">
                    <Checkbox id={`job-year-${y}`} checked={form.years.includes(y)}
                      onCheckedChange={(c) => setForm({ ...form, years: c === true ? [...form.years, y].sort() : form.years.filter((n) => n !== y) })} />
                    <Label htmlFor={`job-year-${y}`} className="font-normal">Year {y}</Label>
                  </div>
                ))}
              </div>
              <p className="text-xs text-gray-500">Leave all unticked if any year can apply.</p>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="job-apply">Apply link</Label>
              <Input id="job-apply" type="url" value={form.applyUrl} placeholder="https://" onChange={(e) => setForm({ ...form, applyUrl: e.target.value })} />
              <p className="text-xs text-gray-500">The employer's own page, where students apply.</p>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="job-source">Original advert</Label>
              <Input id="job-source" type="url" value={form.sourceUrl} placeholder="https://" onChange={(e) => setForm({ ...form, sourceUrl: e.target.value })} />
              <p className="text-xs text-gray-500">Where the job was found, if it isn't the apply link. The same advert can't be added twice.</p>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setEditing(null)}>Cancel</Button>
            <Button onClick={save} disabled={busy === "save" || !form.employer.trim() || !form.title.trim() || (!form.applyUrl.trim() && !form.sourceUrl.trim())}>
              {editing === "new" ? "Add for review" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!approving} onOpenChange={(o) => !o && setApproving(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Approve {approving?.title}</DialogTitle>
            <DialogDescription>Students see it as soon as it's approved. Check the advert first.</DialogDescription>
          </DialogHeader>
          {approving && (
            <div className="space-y-4 text-sm">
              <div className="flex flex-col gap-1.5">
                <a href={approving.sourceUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 font-medium text-green-700 hover:underline">
                  <ExternalLink className="h-4 w-4" />Open the original advert
                </a>
                {approving.applyUrl && (
                  <a href={approving.applyUrl} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 font-medium text-green-700 hover:underline">
                    <ExternalLink className="h-4 w-4" />Open the apply link<span className="font-normal text-gray-500">{host(approving.applyUrl)}</span>
                  </a>
                )}
              </div>
              <div className="space-y-3 rounded-md border p-3">
                {checks.map((check) => (
                  <div key={check.id} className="flex items-start gap-3">
                    <Checkbox id={`check-${check.id}`} className="mt-0.5" checked={ticked.includes(check.id)}
                      onCheckedChange={(c) => setTicked((t) => (c === true ? [...t, check.id] : t.filter((id) => id !== check.id)))} />
                    <Label htmlFor={`check-${check.id}`} className="font-normal leading-snug">
                      {check.label}{check.detail && <span className="block text-gray-500">{check.detail}</span>}
                    </Label>
                  </div>
                ))}
                <p className={`flex items-center gap-2 ${deadlinePassed(approving) ? "text-red-700" : "text-gray-700"}`}>
                  {deadlinePassed(approving) ? <X className="h-4 w-4" /> : <Check className="h-4 w-4 text-green-600" />}
                  {approving.deadline ? `${deadlinePassed(approving) ? "The deadline passed on" : "Open until"} ${day(approving.deadline)}` : "No deadline given"}
                </p>
              </div>
              {approving.asksForPayment && (
                <p className="flex items-center gap-1.5 font-medium text-red-700"><AlertTriangle className="h-4 w-4 shrink-0" />The advert looks like it asks applicants to pay. Read it closely before approving.</p>
              )}
              {approvalBlockers.map((b) => <p key={b} className="flex items-center gap-1.5 text-amber-700"><AlertTriangle className="h-4 w-4" />{b}</p>)}
            </div>
          )}
          <DialogFooter>
            {approving && missing(approving).length > 0 && (
              <Button variant="outline" onClick={() => { const job = approving; setApproving(null); startEdit(job); }}><Pencil className="mr-1 h-4 w-4" />Edit</Button>
            )}
            <Button onClick={approve} disabled={busy === "approve" || approvalBlockers.length > 0 || ticked.length < checks.length}>
              <Check className="mr-1 h-4 w-4" />Approve
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Reject {rejecting?.title}</DialogTitle>
            <DialogDescription>Students won't see it, and the same advert won't be added again. Say why, so others reviewing know.</DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="flex flex-wrap gap-2">
              {REJECTION_REASONS.map((r) => (
                <Button key={r} type="button" size="sm" variant={reason === r ? "default" : "outline"} onClick={() => setReason(r)}>{r}</Button>
              ))}
            </div>
            <Label htmlFor="reject-reason">Reason</Label>
            <Textarea id="reject-reason" rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(null)}>Cancel</Button>
            <Button variant="destructive" onClick={reject} disabled={!reason.trim() || busy === "reject"}>Reject</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!reportsFor} onOpenChange={(o) => !o && setReportsFor(null)}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Reports on {reportsFor?.title}</DialogTitle>
            <DialogDescription>What students said is wrong. Who sent each report isn't kept.</DialogDescription>
          </DialogHeader>
          {!reports && <p className="text-sm text-gray-500">Loading reports…</p>}
          {reports && (
            <ul className="space-y-3">
              {reports.map((r) => (
                <li key={r.id} className={`rounded-md border p-3 text-sm ${r.resolvedAt ? "opacity-60" : ""}`}>
                  <p className="font-medium text-gray-900">{r.reasonLabel}</p>
                  {r.details && <p className="mt-1 whitespace-pre-line text-gray-700">{r.details}</p>}
                  <p className="mt-1 text-xs text-gray-500">
                    {day(r.reportedAt)}{r.resolvedAt && ` · dealt with${r.resolvedBy === "automatic" ? " when the listing closed" : by(r.resolvedBy)} on ${day(r.resolvedAt)}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <DialogFooter className="gap-2">
            {reportsFor?.status === "live" && (
              <Button variant="outline" onClick={() => { const job = reportsFor; setReportsFor(null); setClosing(job); }}>Close listing</Button>
            )}
            <Button onClick={resolveReports} disabled={busy === "resolve" || !reports?.some((r) => !r.resolvedAt)}>
              <Check className="mr-1 h-4 w-4" />It's fine, mark as dealt with
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={!!closing} onOpenChange={(o) => !o && setClosing(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Close {closing?.title}?</DialogTitle>
            <DialogDescription>Students stop seeing it straight away, and anyone opening its link is told it has closed. Any reports on it are marked as dealt with. You can send it back for review later.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setClosing(null)}>Cancel</Button>
            <Button onClick={close} disabled={busy === "close"}>Close listing</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
};
