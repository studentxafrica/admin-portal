export type JobType = "internship" | "attachment" | "graduate_programme" | "entry_level";
export type JobStatus = "pending" | "live" | "rejected" | "closed";

export const JOB_TYPES: { value: JobType; label: string }[] = [
	{ value: "internship", label: "Internship" },
	{ value: "attachment", label: "Attachment" },
	{ value: "graduate_programme", label: "Graduate programme" },
	{ value: "entry_level", label: "Entry-level job" },
];

export const JOB_STATUSES: { value: JobStatus; label: string }[] = [
	{ value: "pending", label: "Waiting for review" },
	{ value: "live", label: "Live" },
	{ value: "rejected", label: "Rejected" },
	{ value: "closed", label: "Closed" },
];

/** A job listing as the admin API returns it. Dates are ISO strings. */
export interface JobListing {
	id: string;
	employer: string;
	title: string;
	type: JobType | null;
	location: string | null;
	remote: boolean;
	paid: boolean | null;
	deadline: string | null;
	summary: string | null;
	courses: string[];
	years: number[];
	applyUrl: string | null;
	publishedAt: string | null;
	status: JobStatus;
	source: string;
	sourceUrl: string;
	addedAt: string | null;
	addedBy: string | null;
	approvedAt: string | null;
	approvedBy: string | null;
	rejectedAt: string | null;
	rejectedBy: string | null;
	rejectionReason: string | null;
	closedAt: string | null;
	/** Who closed it: "admin:<username>", or "automatic" when it closed by itself. */
	closedBy: string | null;
	/** Why it closed by itself: its deadline passed, or the employer took the advert down. */
	closedReason: string | null;
	/** When and why a live listing came back for review by itself. Cleared once it's decided on. */
	returnedAt: string | null;
	returnReason: string | null;
	/** Set while the daily check finds the apply link not working. It comes back for review after 3 days. */
	applyLinkProblem: { since: string; problem: string; days: number } | null;
	/** The advert asks applicants to pay something, a common sign of a scam. */
	asksForPayment: boolean;
	/** The details and summary were drafted automatically from the advert, for a reviewer to check. */
	draftedAutomatically: boolean;
	/** Totals so far. They never say who viewed or clicked. */
	views: number;
	applyClicks: number;
	/** Reports from students that nobody has dealt with yet. */
	openReports: number;
}

/** Something a student said is wrong with a listing. Who sent it isn't kept. */
export interface JobReport {
	id: string;
	reason: string;
	reasonLabel: string;
	details: string | null;
	reportedAt: string;
	resolvedAt: string | null;
	resolvedBy: string | null;
}

/** One week (Monday to Sunday, Kenya time) of how students used jobs. */
export interface JobWeek {
	weekStart: string;
	views: number;
	applyClicks: number;
	liveListings: number;
}

/** What the add and edit forms send. */
export interface JobListingInput {
	employer: string;
	title: string;
	type: JobType | null;
	location: string | null;
	remote: boolean;
	paid: boolean | null;
	deadline: string | null;
	summary: string | null;
	courses: string[];
	years: number[];
	applyUrl: string | null;
	sourceUrl: string | null;
}

export type JobSourceKind = "greenhouse" | "lever" | "workable" | "reliefweb" | "careers_page" | "feed";
/** failing: 3 or more runs in a row have failed. */
export type JobSourceHealth = "working" | "last_failed" | "failing" | "paused" | "not_run";

/** Somewhere job adverts are collected from each morning. */
export interface JobSource {
	id: string;
	name: string;
	kind: JobSourceKind;
	kindLabel: string;
	address: string;
	employer: string | null;
	options: { link_pattern?: string; kenya_only?: boolean };
	status: "active" | "paused";
	health: JobSourceHealth;
	addedAt: string | null;
	addedBy: string | null;
	lastRunAt: string | null;
	lastSuccessAt: string | null;
	failures: number;
	lastError: string | null;
	lastFound: number | null;
	lastNew: number | null;
}

/** A collected advert found unsuitable, still up on the employer's site. */
export interface DroppedAdvert {
	id: string;
	title: string;
	url: string;
	/** Null if its source has since been removed. */
	source: string | null;
	/** ai: the AI check found it unsuitable. other: its title, place or deadline did. */
	droppedBy: "ai" | "other";
	reason: string | null;
	foundAt: string | null;
}
