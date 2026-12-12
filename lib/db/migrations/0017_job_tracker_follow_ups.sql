ALTER TABLE "applications" ADD COLUMN "resume_id" text;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "follow_up_at" timestamp;--> statement-breakpoint
ALTER TABLE "applications" ADD COLUMN "follow_up_reminded_at" timestamp;--> statement-breakpoint
ALTER TABLE "applications" ADD CONSTRAINT "applications_resume_id_resumes_id_fk" FOREIGN KEY ("resume_id") REFERENCES "public"."resumes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "applications_follow_up_idx" ON "applications" USING btree ("follow_up_at");