import { createClient } from 'jsr:@supabase/supabase-js@2';
import type { SupabaseClient } from 'jsr:@supabase/supabase-js@2';
import { ConfigurationError } from './errors.ts';
import { getEnv } from './env.ts';
import type { AssessmentRepository, CreateSubmissionData, PersistAssessmentData } from './pipeline.ts';

/**
 * Server-only Supabase client using the service-role key. This module is
 * imported only by Edge Functions — never by frontend code.
 */
export function createServiceClient(): SupabaseClient {
  const url = getEnv('SUPABASE_URL');
  const serviceRoleKey = getEnv('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !serviceRoleKey) {
    throw new ConfigurationError(
      'Supabase server credentials are not configured. SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are injected automatically in deployed Edge Functions.',
    );
  }
  return createClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}

function assertNoError(error: { message?: string } | null, context: string): void {
  if (error) {
    throw new Error(`${context}: ${error.message ?? 'database error'}`);
  }
}

export function createSupabaseRepository(client: SupabaseClient): AssessmentRepository {
  return {
    async createSubmission(data: CreateSubmissionData): Promise<void> {
      const { error } = await client.from('submissions').insert({
        id: data.id,
        linkedin_url: data.linkedin_url,
        github_username: data.github_username,
        portfolio_url: data.portfolio_url,
        bio: data.bio,
        access_token_hash: data.access_token_hash,
      });
      assertNoError(error, 'Failed to create submission');
    },

    async markSubmissionFailed(
      submissionId: string,
      patch: { evidence_items: unknown[]; analysis_meta: Record<string, unknown> },
    ): Promise<void> {
      const { error } = await client
        .from('submissions')
        .update({
          evidence_items: patch.evidence_items,
          analysis_meta: patch.analysis_meta,
        })
        .eq('id', submissionId);
      assertNoError(error, 'Failed to record failed submission state');
    },

    async persistAssessment(data: PersistAssessmentData): Promise<void> {
      const { error: updateError } = await client
        .from('submissions')
        .update({
          evidence_items: data.evidence,
          analysis_meta: data.analysis_meta,
        })
        .eq('id', data.submission_id);
      assertNoError(updateError, 'Failed to store evidence and analysis metadata');

      if (data.findings.length > 0) {
        const rows = data.findings.map((finding) => ({
          id: finding.id,
          submission_id: data.submission_id,
          agent_category: finding.agent_category,
          claim: finding.claim,
          source_reference: finding.source_reference,
          recommended_fix: finding.recommended_fix,
          evidence_quality: finding.evidence_quality,
          severity: finding.severity,
          status: finding.status,
          rejection_reason: finding.rejection_reason,
          contribution_value: finding.contribution,
        }));
        const { error } = await client.from('findings').insert(rows);
        assertNoError(error, 'Failed to persist findings (accepted and rejected)');
      }

      if (data.correlations.length > 0) {
        const rows = data.correlations.map((correlation) => ({
          id: correlation.id,
          submission_id: data.submission_id,
          finding_id_a: correlation.finding_id_a,
          finding_id_b: correlation.finding_id_b,
          combined_risk_description: correlation.combined_risk_description,
        }));
        const { error } = await client.from('correlations').insert(rows);
        assertNoError(error, 'Failed to persist correlations');
      }

      const { error: scoreError } = await client.from('scores').insert({
        submission_id: data.submission_id,
        total_score: data.score.total_score,
        raw_count: data.score.raw_count,
        accepted_count: data.score.accepted_count,
      });
      assertNoError(scoreError, 'Failed to persist score');
    },
  };
}
