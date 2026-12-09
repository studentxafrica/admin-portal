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
