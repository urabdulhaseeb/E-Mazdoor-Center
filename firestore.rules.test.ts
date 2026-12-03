import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Static & structural security rule verification suite for all invariants
 * documented in security_spec.md (core app, Live Job Marketplace, nationwide cities,
 * custom skills, and strict address isolation).
 */
describe('Firestore Security Rules (Security Invariants)', () => {
  const rulesText = fs.readFileSync(path.resolve(process.cwd(), 'firestore.rules'), 'utf8');

  it('enforces default-deny global safety net', () => {
    expect(rulesText).toContain('match /{document=**}');
    expect(rulesText).toContain('allow read, write: if false;');
  });

  it('strictly isolates privateLimits from all client reads and writes', () => {
    expect(rulesText).toMatch(/match \/privateLimits\/\{limitId\}\s*\{\s*allow read, write: if false;\s*\}/);
  });

  it('forbids client writes to agentLogs and admins', () => {
    expect(rulesText).toMatch(/match \/agentLogs\/\{logId\}[\s\S]*?allow write: if false;/);
    expect(rulesText).toMatch(/match \/admins\/\{uid\}[\s\S]*?allow list, write: if false;/);
  });

  it('enforces email_verified == true on admin email check (Email Spoofing Test)', () => {
    expect(rulesText).toContain('request.auth.token.email_verified == true');
  });

  it('prevents self-assigned admin role on users creation', () => {
    expect(rulesText).toContain("incoming().role in ['worker', 'contractor']");
    expect(rulesText).toContain('incoming().flagged == false');
  });

  it('isolates PII & full addresses (users, workerProfiles, contractorProfiles/private, workerDirectory)', () => {
    expect(rulesText).toMatch(/match \/users\/\{uid\}[\s\S]*?allow get: if isValidId\(uid\) && \(isOwner\(uid\) \|\| isAdmin\(\)\);/);
    expect(rulesText).toMatch(/match \/workerProfiles\/\{uid\}[\s\S]*?allow get: if isValidId\(uid\) && \(isOwner\(uid\) \|\| isAdmin\(\)\);/);
    expect(rulesText).toContain("!data.keys().hasAny(['address', 'addressParts', 'coords', 'wageMin', 'wageMax', 'phone'])");
    expect(rulesText).toMatch(/match \/private\/\{docId\}[\s\S]*?isOwner\(uid\)/);
  });

  it('keeps contractor and job public addresses empty unless explicitly marked public and protects jobs/{jobId}/private', () => {
    expect(rulesText).toContain("data.address.size() == 0 || ('showFullAddress' in data && data.showFullAddress == true)");
    expect(rulesText).toContain("data.address.size() == 0 || ('showFullAddressPublic' in data && data.showFullAddressPublic == true)");
    expect(rulesText).toContain('get(/databases/$(database)/documents/jobs/$(jobId)).data.invitedWorkerIds');
  });

  it('supports nationwide cities without legacy area fields', () => {
    expect(rulesText).not.toContain("'area'");
    expect(rulesText).not.toContain("'workerArea'");
    expect(rulesText).toContain('isValidCityName(data.city)');
    expect(rulesText).toContain('isValidProvince(');
    expect(rulesText).toContain("'kp'");
    expect(rulesText).not.toContain("'kpk'");
  });

  it('validates customSkills catalog with strict immutable text & +1 usage increments', () => {
    expect(rulesText).toMatch(/match \/customSkills\/\{skillKey\}[\s\S]*?incoming\(\)\.usageCount == existing\(\)\.usageCount \+ 1/);
    expect(rulesText).toContain('isValidCustomSkillsList(data.customSkills, 3)');
    expect(rulesText).toContain('isValidCustomSkillsList(data.customSkills, 2)');
    expect(rulesText).toContain('isValidCustomSkillEntry(arr[1])');
  });

  it('restricts job creation to contractors and validates wageMin <= wageMax, headcount 1..50, description <= 1000', () => {
    expect(rulesText).toMatch(/match \/jobs\/\{jobId\}[\s\S]*?isContractorUser\(\)/);
    expect(rulesText).toContain('data.headcount >= 1 && data.headcount <= 50');
    expect(rulesText).toContain('isValidString(data.description, 0, 1000)');
    expect(rulesText).toContain('data.wageMin <= data.wageMax');
    expect(rulesText).toContain('data.index >= 0 && data.index <= 3');
    expect(rulesText).toContain("'addressParts'");
    expect(rulesText).toContain("'localityHint'");
  });

  it('restricts applications to verified workers on open jobs with deterministic 1-per-job ID', () => {
    expect(rulesText).toMatch(/match \/applications\/\{applicationId\}[\s\S]*?isWorkerUser\(\)/);
    expect(rulesText).toContain("applicationId == incoming().jobId + '_' + request.auth.uid");
    expect(rulesText).toContain("data.status in ['open', 'matching', 'partially_filled']");
  });

  it('scopes conversations and messages strictly to participants, rejects blocked sends, and keeps message text immutable', () => {
    expect(rulesText).toMatch(/match \/conversations\/\{conversationId\}[\s\S]*?request\.auth\.uid in resource\.data\.participants/);
    expect(rulesText).toContain("data.status != 'blocked'");
    expect(rulesText).toContain("affectedKeys().hasOnly(['readBy'])");
    expect(rulesText).toContain('incoming().text == existing().text');
  });

  it('scopes savedJobs to worker owner and reports to reporter/admin', () => {
    expect(rulesText).toMatch(/match \/savedJobs\/\{savedJobId\}[\s\S]*?resource\.data\.workerId == request\.auth\.uid/);
    expect(rulesText).toMatch(/match \/reports\/\{reportId\}[\s\S]*?resource\.data\.reporterId == request\.auth\.uid/);
  });

  it('makes ratings immutable after creation and verifies deal membership', () => {
    expect(rulesText).toMatch(/match \/ratings\/\{ratingId\}[\s\S]*?isPartyToDeal\(incoming\(\)\.dealId\)[\s\S]*?allow update, delete: if false;/);
  });

  it('blocks private limit fields from negotiations schema', () => {
    expect(rulesText).not.toContain('contractorMaxBudget');
    expect(rulesText).not.toContain('workerMinWage');
  });

  it('locks cancelled deals and closed offers against non-admin updates', () => {
    expect(rulesText).toContain("existing().status != 'cancelled'");
    expect(rulesText).toContain("existing().status in ['invited', 'negotiating']");
  });
});
