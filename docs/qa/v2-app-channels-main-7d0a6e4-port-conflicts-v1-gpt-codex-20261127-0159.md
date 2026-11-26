# 앱 채널 작업 → `main 7d0a6e4` 이관 충돌 지도

## 2026-11-27 실행 결과 — `main 24166f9` 이관 완료

- 새 기준 브랜치는 `origin/main 24166f9`에서 만든 `feat/app-channels-on-main-20261127`이다.
- 아래 10개 앱 채널 migration은 `20261127020000`~`20261127029000`으로 순서를 보존해 재번호화했다.
- 웹 Toss·webhook은 `credit_purchase` 단일 적립 진입점을 사용한다. `service_role`의 `confirm_cheer_payment` 직접 실행권은 회수했고 pgTAP·Deno 계약도 이에 맞췄다.
- fresh reset 뒤 전체 pgTAP 37파일·689건과 Deno 175건이 통과했다. 아래 내용은 실행 전 충돌 분석 기록으로 유지한다.

> STAMP: 2026-11-27 01:59 KST · model=gpt-codex/gpt-5 · agent=code-builder · skills=haenael-supabase-build · 기준=현재 앱 채널 브랜치 `e5ddcb5`, main `7d0a6e4`, 공통 조상 `610adf1` · 고민=병합을 실행하지 않고 3-way merge와 마이그레이션 실행 순서만으로 이관 위험을 재현했다.

## 결론

앱 채널 전체를 `main 7d0a6e4` 위로 옮기면 Git 3-way merge 기준 수동 충돌은 20파일이다. 더 중요한 의미 충돌은 `confirm_cheer_payment` 권한이다. 앱 채널의 단일 적립 진입점은 직접 실행 권한을 회수하지만, main의 `20261126091000`은 그 권한을 다시 연다. 앱 채널 마이그레이션을 옛 번호 그대로 두면 기존 DB와 fresh reset의 최종 권한이 달라지므로 그대로 이관하면 안 된다.

## 수동 충돌 20파일

| 묶음 | 파일 |
|---|---|
| 누적 문서 | `docs/build-log.md`, `docs/qa/qa-tracker.md`, `docs/구현현황.md`, `wiki/ops/인프라.md` |
| 결제 서버 | `supabase/functions/_shared/toss-webhook-handler.security.test.ts`, `supabase/functions/_shared/toss-webhook-handler.ts`, `supabase/functions/_shared/toss.ts`, `supabase/functions/toss-confirm/index.test.ts`, `supabase/functions/toss-confirm/index.ts`, `supabase/tests/alimtalk_fallback.test.sql` |
| 계약 검사 | `scripts/qa/run-contract-mutations.mjs`, `web/qa/contracts/deploy-env.contract.json` |
| 분석 동의·셸 | `web/e2e/analytics-consent.spec.ts`, `web/src/app/layout.tsx`, `web/src/components/analytics/__tests__/AnalyticsConsent.test.tsx`, `web/src/lib/analytics/consent.ts` |
| 웹 의존성·타입 | `web/package.json`, `web/package-lock.json`, `web/src/lib/__tests__/toss-webhook.test.ts`, `web/src/lib/supabase/database.types.ts` |

산출 근거는 작업트리를 바꾸지 않는 `git merge-tree <공통조상> 7d0a6e4 e5ddcb5`이다. 같은 경로를 양쪽이 수정했지만 자동 병합된 파일은 위 숫자에 포함하지 않았다.

## 마이그레이션 번호 충돌

앱 채널 브랜치의 미운영 마이그레이션 묶음은 아래 순서다.

1. `20261118010000_app_channel_store_purchase.sql`
2. `20261118020000_app_channel_store_purchase_review_fixes.sql`
3. `20261118030000_mobile_server_endpoints.sql`
4. `20261118040000_app_channel_review_round3.sql`
5. `20261118041000_google_external_report_worker.sql`
6. `20261118050000_app_channel_review_round4.sql`
7. `20261118060000_app_channel_review_round5.sql`
8. `20261118070000_account_deletion_state_machine.sql`
9. `20261118080000_unified_purchase_credit.sql`
10. `20261119010000_purchase_credit_round7_fixes.sql`

main에는 이후 번호 `20261120010000`, `20261126010000`, `20261126020000`, `20261126090000`~`20261126140000`이 이미 있다. 이관 때 앱 채널 10개를 main 최신 번호 뒤의 연속 번호로 재번호화하고 내부 순서를 유지해야 한다. 이 문서는 번호를 바꾸지 않았고 병합도 실행하지 않았다.

### 반드시 함께 해소할 의미 충돌

- `20261119010000_purchase_credit_round7_fixes.sql`은 `confirm_cheer_payment`를 포함한 내부 적립 함수의 `service_role` 직접 실행 권한을 회수한다.
- main의 `20261126091000_restore_confirm_cheer_payment_service_role.sql`은 반대로 그 권한을 부여하며, main `toss-confirm/index.ts`도 `confirm_cheer_payment`를 직접 호출한다.
- 앱 채널판 `toss-confirm/index.ts`와 webhook 경로는 `credit_purchase` 단일 진입점으로 옮겨졌다. 따라서 이관 시 main의 카카오·알림 보정은 보존하되 결제 확정 호출은 `credit_purchase` 계약으로 합쳐야 한다.
- 재번호화 뒤 fresh reset과 기존 main DB 추가 적용에서 모두 `service_role`이 `credit_purchase`만 실행할 수 있는지 같은 권한 시험을 돌려야 한다.

## 미충돌이지만 함께 옮겨야 하는 7회차 수정

아래 5파일은 `7d0a6e4`에 없어서 텍스트 충돌은 없지만, 앞의 앱 채널 스키마와 함수가 없으면 독립 적용할 수 없다.

- `supabase/functions/verify-store-purchase/index.ts`
- `supabase/functions/_shared/purchase-credit-state.ts`
- `supabase/functions/_shared/purchase-credit-state.test.ts`
- `supabase/migrations/20261119010000_purchase_credit_round7_fixes.sql`
- `supabase/tests/purchase_credit_round7.test.sql`

## 이관 후 최소 재검증

1. fresh reset에서 앱 채널·main 마이그레이션 전량 적용.
2. 기존 main 마이그레이션 이력이 있는 DB에 재번호화한 앱 채널 묶음 순방향 적용.
3. 두 DB 모두 `purchase_credit_round7.test.sql`과 전체 `supabase test db` 통과.
4. 웹 Toss 성공·멱등 재전송·알림톡 fallback, Apple·Google Play·Toss IAP 검증, 계정 삭제 경합을 다시 실행.
5. `database.types.ts`, 배포 환경 계약, package lock은 손병합 뒤 재생성한다.

KNOWLEDGE_QUERY: 저장소 거버넌스의 앱 채널 결정·요청, BRAIN의 앱인토스 유통 채널 제약, PRD v0.2.0, 7회차 리뷰, main `7d0a6e4`와 현재 브랜치의 3-way merge를 조회했다.
HITS_USED: D-056의 3채널 출시 범위, BRAIN의 "채널이 화면·결제·심사를 제약한다"는 기준, 7회차의 단일 적립 진입점 계약을 파일·마이그레이션 충돌 판정에 사용했다.
HITS_REJECTED: 외부 콘솔 상태와 실결제 결과는 이관 충돌을 판정하지 못하므로 이 문서 근거에서 제외했다.
HITS_APPLIED: `git merge-tree`의 20파일 → "수동 충돌 20파일", migration tree와 `20261126091000` → "마이그레이션 번호 충돌"과 권한 의미 충돌에 반영했다.
CONFLICTS: main은 `confirm_cheer_payment` 직접 권한을 복구하지만 앱 채널 계약은 `credit_purchase` 외 직접 권한을 금지한다. 이관 때 앱 채널 단일 진입점이 우선이다.
SOURCES/MODEL: gpt-codex/gpt-5 · `wiki/거버넌스/요청.md` · `wiki/거버넌스/결정.md` · `docs/plan/prd-app-channels-v0.2.0-claude-opus-20261116-2140.md` · `docs/qa/review-app-channels-1258dfa-v0.7.0-gpt-codex-20261118.md` · BRAIN `wiki/business/영업/idea-유통채널-후보-앱인토스.md` · Git objects `610adf1`, `e5ddcb5`, `7d0a6e4`.
