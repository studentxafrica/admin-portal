import { useCallback, useEffect, useState } from "react";
import axiosInstance from "@/api/axios";
import { useToast } from "@/hooks/use-toast";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ExternalLink, Send } from "lucide-react";
import { DroppedAdvert, JobSource } from "@/types/job";

const PER_PAGE = 20;
const ALL = "all";

const message = (error: unknown, fallback: string) =>
  (error as { response?: { data?: { message?: string } } })?.response?.data?.message || fallback;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Africa/Nairobi" });

const BY = {
  ai: { label: "AI check", className: "bg-purple-50 text-purple-800 hover:bg-purple-50" },
  other: { label: "Title, place or deadline", className: "bg-gray-100 text-gray-700 hover:bg-gray-100" },
};

/**
 * Collected adverts that were left out as unsuitable, with why, so a reviewer
 * can catch a good role left out by mistake and send it for review.
 */
export const DroppedAdverts = ({ sources }: { sources: JobSource[] }) => {
  const { toast } = useToast();
  const [adverts, setAdverts] = useState<DroppedAdvert[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [source, setSource] = useState(ALL);
  const [droppedBy, setDroppedBy] = useState(ALL);
  const [failed, setFailed] = useState(false);
  const [sending, setSending] = useState<string | null>(null);

  const load = useCallback(async (next: number) => {
    try {
      const { data } = await axiosInstance.get("/jobs/admin/dropped-adverts", {
        params: {
          page: next, per_page: PER_PAGE,
          source: source === ALL ? undefined : source,
          dropped_by: droppedBy === ALL ? undefined : droppedBy,
        },
      });
      const found = data.data.adverts as DroppedAdvert[];
      setAdverts((shown) => (next === 1 || !shown ? found : [...shown, ...found]));
      setTotal(data.data.pagination.total);
      setPages(data.data.pagination.pages);
      setPage(next);
      setFailed(false);
    } catch (error) {
      setFailed(true);
      toast({ title: "Couldn't load the adverts left out", description: message(error, "Try again in a moment."), variant: "destructive" });
    }
  }, [source, droppedBy, toast]);

  useEffect(() => { load(1); }, [load]);

  const sendForReview = async (advert: DroppedAdvert) => {
    setSending(advert.id);
    try {
      await axiosInstance.post(`/jobs/admin/dropped-adverts/${advert.id}/review`);
      toast({ title: "Sent for review", description: `${advert.title} is now waiting in Jobs. Fill in what's missing before approving it.` });
      setAdverts((shown) => shown?.filter((a) => a.id !== advert.id) ?? null);
      setTotal((n) => n - 1);
    } catch (error) {
      const existing = (error as { response?: { data?: { existingId?: string } } })?.response?.data?.existingId;
      if (existing) {
        toast({ title: "Already in Jobs", description: `${advert.title} had already been added, so nothing changed.` });
        setAdverts((shown) => shown?.filter((a) => a.id !== advert.id) ?? null);
        setTotal((n) => n - 1);
      } else {
        toast({ title: "That didn't work", description: message(error, "Try again in a moment."), variant: "destructive" });
      }
    } finally {
      setSending(null);
    }
  };

  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900">Left out</h2>
          <p className="max-w-2xl text-sm text-gray-500">
            Adverts found unsuitable, newest first, and why. If a good role was left out by mistake, send it for review.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Select value={droppedBy} onValueChange={setDroppedBy}>
            <SelectTrigger className="w-56" aria-label="Left out by"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Left out by any check</SelectItem>
              <SelectItem value="ai">Left out by the AI check</SelectItem>
              <SelectItem value="other">Left out by title, place or deadline</SelectItem>
            </SelectContent>
          </Select>
          <Select value={source} onValueChange={setSource}>
            <SelectTrigger className="w-48" aria-label="Source"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All sources</SelectItem>
              {sources.map((s) => <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>)}
            </SelectContent>
          </Select>
        </div>
      </div>

      {!adverts && !failed && <p className="text-sm text-gray-500">Loading…</p>}
      {failed && !adverts && (
        <Card><CardContent className="space-y-3 p-6"><p className="text-gray-700">The adverts left out couldn't be loaded.</p><Button variant="outline" onClick={() => load(1)}>Try again</Button></CardContent></Card>
      )}
      {adverts && adverts.length === 0 && (
        <Card><CardContent className="p-6 text-sm text-gray-500">Nothing left out{source !== ALL || droppedBy !== ALL ? " that matches" : ""}.</CardContent></Card>
      )}

      {adverts && adverts.length > 0 && (
        <Card>
          <CardContent className="divide-y p-0">
            {adverts.map((advert) => (
              <div key={advert.id} className="grid gap-3 px-6 py-4 lg:grid-cols-[1fr_auto] lg:items-center">
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <a href={advert.url} target="_blank" rel="noopener noreferrer" className="inline-flex max-w-full items-center gap-1 font-semibold text-gray-900 hover:text-green-700 hover:underline">
                      <span className="truncate">{advert.title}</span><ExternalLink className="h-3.5 w-3.5 shrink-0" />
                    </a>
                    <Badge className={BY[advert.droppedBy].className}>{BY[advert.droppedBy].label}</Badge>
                  </div>
                  {advert.reason && <p className="text-sm text-gray-700">{advert.reason}</p>}
                  <p className="text-xs text-gray-500">
                    {[advert.source ?? "Source removed", advert.foundAt && `found ${day(advert.foundAt)}`].filter(Boolean).join(" · ")}
                  </p>
                </div>
                <Button size="sm" variant="outline" onClick={() => sendForReview(advert)} disabled={sending === advert.id}>
                  <Send className="mr-1 h-4 w-4" />{sending === advert.id ? "Sending…" : "Send for review"}
                </Button>
              </div>
            ))}
          </CardContent>
        </Card>
      )}

      {adverts && adverts.length > 0 && (
        <div className="flex items-center justify-between text-sm text-gray-500">
          <span>Showing {adverts.length} of {total}</span>
          {page < pages && <Button size="sm" variant="outline" onClick={() => load(page + 1)}>Show more</Button>}
        </div>
      )}
    </section>
  );
};
