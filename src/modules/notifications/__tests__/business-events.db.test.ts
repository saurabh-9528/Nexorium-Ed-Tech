import { beforeAll, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { literal, localClient, localRepository, sql } from "../../../../tests/db/notification-postgres";
import { enqueueNotificationDeliveries } from "../services/notification-enqueue.service";
import { processOutboxBatch } from "../services/notification-outbox.service";
import {
  emitAssignmentGradedEvent,
  emitAssignmentPublishedEvent,
  emitPaymentReconciliationRequiredEvent,
  emitPaymentSettledEvent,
  emitStudentVerificationSubmittedEvent,
  type BusinessEventProducerDeps,
} from "../events";
import type { EmailProvider } from "@/shared/lib/email/types";

const repo = localRepository();
const client = localClient();

function makePgProducerDeps(): BusinessEventProducerDeps {
  return {
    enqueue: (events) => enqueueNotificationDeliveries(events, repo),
    listRecipientsByRole: async (roles, collegeId, limit = 100, offset = 0) => {
      const { data, error } = await client.rpc("list_notification_recipients_by_role", {
        p_roles: roles,
        p_college_id: collegeId ?? null,
        p_limit: limit,
        p_offset: offset,
      });
      if (error) throw new Error("RPC_FAILED");
      return Array.isArray(data) ? (data as string[]) : [];
    },
    listCourseEnrolledStudentIds: async (courseId, limit = 100, offset = 0) => {
      const { data, error } = await client.rpc("list_course_enrolled_student_ids", {
        p_course_id: courseId,
        p_limit: limit,
        p_offset: offset,
      });
      if (error) throw new Error("RPC_FAILED");
      return Array.isArray(data) ? (data as string[]) : [];
    },
    getProfileName: async () => "PG Test Student",
    getCourseTitle: async () => "PG Test Course",
  };
}

describe.skipIf(!process.env.NEXORIUM_TEST_DATABASE_URL || process.env.NEXORIUM_EVENT_INTEGRATION !== "1")(
  "P2-T07-F1-C2 PG16 business event integration & concurrency",
  () => {
    const collegeA = randomUUID();
    const collegeB = randomUUID();
    const adminPlatform = randomUUID();
    const adminCollegeA = randomUUID();
    const adminCollegeB = randomUUID();
    const studentA = randomUUID();
    const studentSuspended = randomUUID();
    const instructor = randomUUID();
    const course = randomUUID();
    const producerDeps = makePgProducerDeps();

    beforeAll(async () => {
      await sql(`
        INSERT INTO public.colleges (id, name, normalized_name, university_name, state, district, is_partner, is_active) VALUES
          ('${collegeA}', 'College A', 'college a', 'Uni A', 'KA', 'BLR', true, true),
          ('${collegeB}', 'College B', 'college b', 'Uni B', 'TN', 'CHN', true, true);

        INSERT INTO auth.users (id, email, email_confirmed_at) VALUES
          ('${adminPlatform}', '${adminPlatform}@example.invalid', now()),
          ('${adminCollegeA}', '${adminCollegeA}@example.invalid', now()),
          ('${adminCollegeB}', '${adminCollegeB}@example.invalid', now()),
          ('${studentA}', '${studentA}@example.invalid', now()),
          ('${studentSuspended}', '${studentSuspended}@example.invalid', now()),
          ('${instructor}', '${instructor}@example.invalid', now());

        UPDATE public.profiles SET account_status = 'suspended' WHERE id = '${studentSuspended}';

        INSERT INTO public.user_roles (user_id, role, college_id) VALUES
          ('${adminPlatform}', 'platform_admin', NULL),
          ('${adminCollegeA}', 'college_admin', '${collegeA}'),
          ('${adminCollegeB}', 'college_admin', '${collegeB}');

        INSERT INTO public.courses (id, instructor_id, title, slug, description, price_paise, status)
        VALUES ('${course}', '${instructor}', 'PG Test Course', 'pg-test-${course.slice(0, 8)}', 'Desc', 10000, 'published');

        INSERT INTO public.enrollments (student_id, course_id, status, progress_percent) VALUES
          ('${studentA}', '${course}', 'active', 20),
          ('${studentSuspended}', '${course}', 'active', 0);
      `);
    });

    it("enforces tenant isolation and denies anon/authenticated on recipient RPCs", async () => {
      const collegeAReviewers = await producerDeps.listRecipientsByRole!(
        ["platform_admin", "college_admin"],
        collegeA
      );
      expect(collegeAReviewers).toContain(adminPlatform);
      expect(collegeAReviewers).toContain(adminCollegeA);
      expect(collegeAReviewers).not.toContain(adminCollegeB);

      const enrolled = await producerDeps.listCourseEnrolledStudentIds!(course);
      expect(enrolled).toEqual([studentA]);

      await expect(
        sql(`set role anon; select * from public.list_notification_recipients_by_role(array['platform_admin'], null, 10, 0);`)
      ).rejects.toThrow();
      await expect(
        sql(`set role authenticated; select * from public.list_course_enrolled_student_ids('${course}', 10, 0);`)
      ).rejects.toThrow();
    });

    it("persists, deduplicates, and processes multi-event workflows end-to-end", async () => {
      const sendEmail = vi.fn<EmailProvider["sendEmail"]>(async () => ({
        sent: true,
        provider: "mock",
        messageId: "msg-1",
      }));
      const provider: EmailProvider = { providerName: "mock", sendEmail };

      const profileId = randomUUID();
      const orderId = randomUUID();
      const txId = randomUUID();
      const subId = randomUUID();
      const assignId = randomUUID();

      await emitStudentVerificationSubmittedEvent(
        { studentProfileId: profileId, studentUserId: studentA, collegeId: collegeA, resubmissionCount: 0, kind: "initial" },
        producerDeps
      );
      await emitPaymentSettledEvent(
        { orderId, transactionId: txId, studentId: studentA, courseId: course, amountPaise: 10000 },
        producerDeps
      );
      // Replay exact same payment event -> deduplicated
      const replay = await emitPaymentSettledEvent(
        { orderId, transactionId: txId, studentId: studentA, courseId: course, amountPaise: 10000 },
        producerDeps
      );
      expect(replay).toEqual({ inserted: 0, deduplicated: 2 });

      await emitPaymentReconciliationRequiredEvent(
        { orderId, transactionId: randomUUID(), reason: "distinct_capture_on_paid_order" },
        producerDeps
      );
      await emitAssignmentPublishedEvent(
        { assignmentId: assignId, courseId: course, assignmentTitle: "PG Lab 1" },
        producerDeps
      );
      await emitAssignmentGradedEvent(
        { submissionId: subId, studentId: studentA, assignmentTitle: "PG Lab 1", score: 95, maxScore: 100 },
        producerDeps
      );

      const summary = await processOutboxBatch({ repo, emailProvider: provider }, { batchSize: 20 });
      expect(summary.claimed).toBe(8);
      expect(summary.accepted).toBe(8);
      expect(sendEmail).toHaveBeenCalledTimes(2);

      // Verify studentA does NOT receive payment reconciliation alert
      const adminAlerts = await sql(
        `select count(*) from public.notifications where recipient_id = '${adminPlatform}' and title = 'Payment reconciliation required'`
      );
      const studentAlerts = await sql(
        `select count(*) from public.notifications where recipient_id = '${studentA}' and title = 'Payment reconciliation required'`
      );
      expect(adminAlerts).toBe("1");
      expect(studentAlerts).toBe("0");
    });

    it.each([2, 5, 10])("prevents duplicates under %i concurrent producer calls", async (level) => {
      const subId = randomUUID();
      const results = await Promise.all(
        Array.from({ length: level }, () =>
          emitAssignmentGradedEvent(
            { submissionId: subId, studentId: studentA, assignmentTitle: "Concurrent Lab", score: 90, maxScore: 100 },
            producerDeps
          )
        )
      );
      const totalInserted = results.reduce((acc, r) => acc + r.inserted, 0);
      expect(totalInserted).toBe(2);
      const rows = await sql(
        `select count(*) from public.notification_outbox where idempotency_key like ${literal(`assignment.graded:${subId}.graded:%`)}`
      );
      expect(rows).toBe("2");
    });
  }
);
