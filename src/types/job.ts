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
	closedBy: string | null;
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
