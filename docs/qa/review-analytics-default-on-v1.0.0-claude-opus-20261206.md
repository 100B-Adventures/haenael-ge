# 독립 코드리뷰: 분석·광고 측정 기본 켜기 (D-065)

- 대상: `haenael-ge-pixel` 브랜치 `feat/meta-pixel-20261205`, 범위 `git diff c4c649a..HEAD`(운영 2.4.5 대비 4커밋: 6341d08, f3145e6, f38e751, 8849403)
- 기준: `wiki/거버넌스/결정.md` D-065(최신·우선), D-059, D-060
- 리뷰 모델: Claude Opus 5.5 / 작성 모델: Claude Sonnet 5.5 (크로스모델은 아니다. 같은 계열이라 맹점 상쇄는 제한적이다)
- 방법: 코드 판독. 빌드·테스트·브라우저 구동 안 함(지시: CI 가 돈다). 회차: 1회차
- 기반 포맷: `docs/qa/v2-staging-qa-v1.0.0-gpt-codex-20261025-0815.md` 의 판정·목록 구조와 code-reviewer 역할 정의의 출력 형식

## 결론

**REVIEW_VERDICT: BLOCK** (MAJOR 2건, MINOR 9건)

D-065의 켜기·끄기 골격(비로그인 첫 방문 로드, 거부 후 새로 고침 뒤 미로드, 내부 표식, 가입 전환 1회, 결제 경로 차단)은 코드상 맞다. 막히는 이유는 Meta 픽셀 스크립트(fbevents.js)가 기본으로 하는 자동 동작 두 가지를 끄지 않은 것이다.

1. 버튼 클릭 때 폼 값을 Meta로 보내는 자동 설정(autoConfig)이 켜져 있다. 그래서 처리방침의 "전화번호·이메일은 보내지 않습니다"와 어긋난다. 환전 신청 폼에는 계좌번호·예금주·전화번호가 있다.
2. 주소 이력이 바뀔 때마다 PageView를 자동으로 보낸다. 그래서 화면 이동마다 PageView가 두 번 쌓이고, 뒤로 가기로 초대 주소에 돌아오면 초대 토큰이 든 주소가 Meta로 갈 수 있다.

두 건 모두 `initMetaPixel` 안에서 init 앞에 두 줄을 넣으면 고쳐진다.

## 할 일별 판정

| # | 항목 | 판정 | 근거 |
|---|---|---|---|
| ① | 비로그인 첫 방문 로드 | 맞음 | `account-consent.ts:35-37` 비로그인은 저장값(없으면 null)을 그대로 돌려준다. `consent.ts:31-33` `isAnalyticsAllowed(null)=true`. GA `GoogleAnalytics.tsx:35-41`, Clarity `MicrosoftClarity.tsx:213-218`, 픽셀 `MetaPixel.tsx:14` 세 곳 모두 계정 확인(`undefined`)이 끝나면 싣는다 |
| ① | 거부 뒤 다음 화면부터 미로드, GA4 consent denied | 맞음 | `AnalyticsConsentControls.tsx:14` 거부 직전이 켜짐이면 새로 고침한다. `consent.ts:85-99` 그 자리에서 gtag consent update denied, Clarity consentv2 denied, `fbq consent revoke`, `_ga/_gid/_clck/_clsk/_fbp/_fbc` 쿠키 삭제. 새로 고침 뒤 `account-consent.ts:37` 이 denied 를 돌려줘 세 도구 모두 렌더 안 함 |
| ① | 내부 표식 | Clarity·픽셀은 끔, GA4는 끄지 않고 표시만 함 | `MicrosoftClarity.tsx:217`, `meta-pixel.ts:45`. GA4는 `index.ts:112` 가 `traffic_type=internal` 만 싣는다. 실제로 빠지는지는 GA4 관리자 화면의 내부 트래픽 필터가 "활성"이어야 한다(미검증). MINOR-5 참고 |
| ① | CompleteRegistration 1회 | 맞음 | `conversions.ts:27-38` 회원별 localStorage 표식과 `eventID=haenael-signup:<id>`. 함수 안에 await 가 없어 표식이 같은 틱에 찍히므로, effect 가 두 번 돌아도 두 번째는 `wasSent` 에서 멈춘다. `SignupConversion.tsx:37` 이 쿠키를 지운다 |
| ② | 2.4.5 회귀(GlitchTip·응원 문구) | 문제없음 | `origin/main`=c4c649a 가 이 브랜치의 조상이다. diff 파일 목록에 sentry/glitchtip/instrumentation/cheer 관련 파일이 0건이다. `next.config.ts` CSP 는 이번 diff 에서 안 바뀌었고, 이미 `connect.facebook.net`·`www.facebook.com`·`*.clarity.ms`·GlitchTip 을 허용한다(52-53, 74-77행) |
| ③ | 처리방침과 실제 동작 | 어긋남 2건 | MAJOR-1(폼 값), MINOR-5(내부 방문 문구). 국외 이전 수령자 Google·Microsoft·Meta 3곳, 미국, 거부 방법(`/privacy` 안의 "분석·광고 측정 끄기", 마이페이지 법적 링크·푸터에서 도달)은 맞다 |
| ④ | 결제(/payment)·초대 경로에서 픽셀이 결제 정보를 보내지 않나 | 결제는 맞음, 초대는 뒤로 가기 경로가 남음 | `PurchaseConversion.tsx` 는 fbq 를 부르지 않는다. `/payment/success` 는 문서 로드라 픽셀이 안 실리고, `PurchaseConversion.tsx:84` 가 주소를 `/g/<slug>` 로 바꾼 뒤에야 실린다. 그래서 paymentKey·orderId·amount 가 든 주소를 픽셀이 보지 못한다. 초대는 MAJOR-2 |
| ⑤ | 거부값 저장·로그인 동기화 엣지 | 결함은 아니지만 고칠 것 3건 | MINOR-1(다른 계정이 거부를 이어받음), MINOR-2(조회 실패 시 측정됨), MINOR-3(로그아웃 때 켜진 사람의 GA가 denied 로 굳음) |

## MAJOR

**MAJOR-1 [축2 회귀·처리방침] `web/src/lib/analytics/meta-pixel.ts:49-68` 픽셀 자동 설정(autoConfig)을 끄지 않아 폼 값이 Meta로 간다**

- 문제: `initMetaPixel` 이 `fbq("init", pixelId)`(64행)만 부르고 `fbq("set", "autoConfig", false, pixelId)` 를 init 앞에 두지 않았다. Meta 공식 문서는 자동 설정에 대해 이렇게 쓴다. "When a visitor clicks a button, the Meta Pixel's JavaScript code automatically detects and passes the relevant form fields to Meta", "send button click and page metadata". 끄는 법은 `fbq('set', 'autoConfig', false, 'FB_PIXEL_ID')` 를 init 위에 두는 것이다(developers.facebook.com/documentation/meta-pixel/advanced).
- 어긋나는 것:
  - 처리방침 `web/src/lib/copy/generated/app-privacy-page.ts:107` TEXT_107 "닉네임, 전화번호, 이메일은 보내지 않습니다."
  - 같은 파일 112행 TEXT_116 은 Meta 수집 항목을 "방문 페이지 주소, 회원가입 완료 이벤트, 쿠키 식별자, 기기·브라우저 정보, IP" 로만 적었다. 버튼 클릭·폼 항목은 없다.
  - 픽셀이 실리는 비민감 경로의 `web/src/components/cashout/CashoutRequestForm.tsx` 302-342행에는 계좌번호(`cashout-account`), 예금주(`autoComplete="name"`), 전화번호(`type="tel"`)가 있다. 응원 문구·닉네임 입력도 같다.
  - D-065 이전에는 픽셀이 아예 없었다. 이번 diff 가 처음으로 모든 방문자에게 이 경로를 연다.
  - 덧붙임: Events Manager 의 "자동 고급 매칭" 설정이 켜져 있으면 이메일·전화가 해시되어 간다. 운영 픽셀 설정은 확인하지 못했다(미검증).
- 고치는 법: `initMetaPixel` 에서 init 직전에 `window.fbq("set", "autoConfig", false, pixelId)`. Events Manager 에서 자동 고급 매칭이 꺼져 있는지 확인하고 그 결과를 원장에 적는다. 테스트(`web/src/lib/__tests__/meta-pixel.test.ts`)에 init 보다 autoConfig 호출이 먼저라는 단언을 추가한다.

**MAJOR-2 [축2 회귀·④] `web/src/lib/analytics/meta-pixel.ts:49-68`, `web/src/components/analytics/MetaPixel.tsx:16-20` 주소 이력 변경 때의 자동 PageView를 끄지 않았다**

- 문제: fbevents.js 는 주소 이력이 바뀌면 PageView 를 스스로 보낸다. Meta SPA 가이드에는 "You can set `disablePushState` to `true` to stop sending `PageView` events on history state changes" 라고 나와 있다. 이 코드는 `MetaPixel.tsx:19` 에서 경로마다 PageView 를 직접 보내면서 `fbq.disablePushState = true` 는 두지 않았다. 결과는 두 가지다.
  1. (근거 확인) 클라이언트 화면 이동마다 PageView 가 2번 간다. 수동으로 한 번, 자동으로 한 번이다. D-065 의 목적은 광고 성과 측정인데, 그 기준 수치가 부풀어 오른다.
  2. (미검증, popstate 포함 여부는 확인 못 함) 사용자가 `/invite/<token>`(문서 로드, 픽셀 없음)에서 `Link href="/"`(`app/invite/[token]/page.tsx:66`)로 홈에 가면 그 화면에서 픽셀이 실린다. 이어서 브라우저 뒤로 가기를 누르면 Next 라우터가 클라이언트에서 `/invite/<token>` 을 복원한다. 이때 `MetaPixel` 은 민감 경로라 직접 보내지 않지만, fbevents 의 이력 감지는 이 조건을 모른다. 그래서 초대 토큰이 든 `dl` 이 Meta로 갈 수 있다. `SensitiveNavigationBoundary.tsx:21-35` 는 a 태그 클릭만 가로채고 popstate 는 막지 않는다.
- 어긋나는 것: `web/src/lib/analytics/index.ts:44` 주석 "결제 키와 초대 토큰이 URL에 포함될 수 있어 외부 분석 도구가 읽으면 안 되는 경로". 처리방침 TEXT_107 "결제·초대 주소는 측정하지 않습니다."
- 고치는 법: `initMetaPixel` 에서 스텁을 만든 직후, 스크립트가 로드되기 전에 `fbq.disablePushState = true`. PageView 는 지금처럼 `MetaPixel.tsx` 의 민감 경로 차단을 거친 수동 호출 하나만 남긴다. 운영 배포 뒤 Events Manager 테스트 이벤트에서 홈 → 목표 화면 이동 1회에 PageView 1건이 찍히는지 본다.
- 같은 원인이 이미 있던 자리(이번 diff 는 아님, `NEXT_RELEASE:`): GA4 "향상된 측정 > 브라우저 기록 기반 페이지 변경"과 Clarity 의 주소 기록도 뒤로 가기로 돌아온 초대 주소를 볼 수 있다. 지금까지는 동의자에게만 해당했는데 D-065 로 전원이 대상이 된다. GA4 관리자 설정 확인, 그리고 초대 화면이 토큰을 읽은 직후 `history.replaceState` 로 토큰을 주소에서 빼는 방안을 권한다.

## MINOR

1. **[축2 ⑤] `web/src/lib/analytics/account-consent.ts:54-63` 다른 계정이 거부값을 이어받는다.** A가 거부한 기기에서 로그아웃하면 `consent.ts:54` 때문에 denied 가 남는다(의도된 동작이다). 그 뒤 같은 기기에서 B(계정 값 null)가 로그인하면 이 블록이 B 계정에 `analytics_consent='denied'` 를 저장한다. B는 고른 적이 없는데 모든 기기에서 측정에서 빠진다. 개인정보 쪽으로는 보수적인 방향이지만 B의 계정 기록이 사실과 다르다. 고치는 법: 비로그인 상태에서 거부한 경우에만 계정으로 올린다. 예를 들어 거부값에 저장 주체(anon/계정 id)를 함께 적는다. 또는 로그아웃 때 계정에서 온 denied 는 "기기 거부"로 남기되 다음 계정에 올리지 않는다.
2. **[축2 ⑤] `web/src/lib/analytics/account-consent.ts:35-37, 45-47` 계정 조회가 실패하면 측정이 켜진다.** 계정에서 거부한 회원이 새 기기에서 `member` 조회 오류를 만나면 `localConsent`(null)가 돌아오고 세 도구가 실린다. 인증 조회가 네트워크 오류로 실패해도 비로그인으로 취급돼 같은 결과가 난다. TEXT_115 "로그인한 경우 계정에도 저장되어 다른 기기에서도 적용"과 어긋난다. 고치는 법: 로그인은 확인됐는데 계정 조회가 실패하면 `undefined`(미확정, 미로드)를 유지하고 재시도한다.
3. **[축2 ⑤] `web/src/components/analytics/AnalyticsConsentProvider.tsx:50-53` + `web/src/lib/analytics/consent.ts:56-67` 로그아웃 때 켜진 사람의 측정을 끈다.** 거부하지 않은 사람(null/granted)도 `clearAnalyticsConsent` 가 gtag consent denied 를 보내고 `_ga`·`_fbp` 쿠키를 지운다. 그 뒤 상태는 다시 "켜짐"이 되지만, 이미 초기화된 GA 는 `index.ts:88` 에서 바로 반환하므로 그 탭에서는 denied 로 굳는다. 로그아웃 자체는 `/auth/logout` 서버 라우트라 대부분 새로 고침되지만, 다른 탭에는 SIGNED_OUT 이 그대로 전달된다. 로그아웃할 때마다 GA 클라이언트 ID 가 새로 생겨 사용자 수도 부푼다. 고치는 법: D-065 에서 로그아웃은 저장된 "granted" 키만 지우고, consent update·쿠키 삭제는 하지 않는다.
4. **[축2 ⑤] `web/src/lib/analytics/account-consent.ts:49-51` 방금 한 비로그인 거부를 계정 값이 덮는다.** 비로그인 상태에서 끈 사람이 다른 기기에서 "다시 켜기"를 저장해 둔 계정으로 로그인하면 granted 로 바뀐다. 거부 수단이 법적 안전장치인 구조라면 가장 최근 의사가 이겨야 한다. 고치는 법: 갱신 시각을 비교하거나, 둘 중 하나라도 denied 면 denied 로 맞춘다.
5. **[③] `web/src/lib/copy/generated/app-privacy-page.ts:107` "회사 임직원의 내부 방문 … 은 측정하지 않습니다"가 GA4 실제 동작과 다르다.** GA4는 내부 방문도 수집하고 `traffic_type=internal` 표시만 단다(`index.ts:112`). 표시가 달린 내부 방문이 실제로 빠지려면 GA4 필터가 "활성"이어야 한다. 또 같은 세션 도중에 `?internal=1` 을 열면 init 이 이미 끝난 뒤라 표시가 붙지 않는다. 고치는 법: 문구를 "내부 방문은 분석에서 제외합니다"로 바꾸거나 GA4도 표식이 있으면 싣지 않는다. GA4 필터 상태는 관리자 화면에서 확인해 기록한다.
6. **[배포 전제] `web/qa/contracts/deploy-env.contract.json:36` `NEXT_PUBLIC_META_PIXEL_ID` 가 optional 이다.** Vercel 운영 env 가 비어 있으면 배포 검사를 통과한 채 픽셀이 조용히 꺼진다(`meta-pixel.ts:30-33`). 그러면 D-065 "Meta 픽셀(1678305073814051)을 기본으로 싣는다"가 지켜지지 않는다. `.env.example` 에도 없다. 고치는 법: D-065 이후에는 필수로 바꾸거나, 배포 체크리스트에 값 일치 확인을 넣는다.
7. **[③ 법률, 미검증] `app-privacy-page.ts:81` TEXT_080 "제3자에게 제공하지 않습니다"와 Meta 픽셀.** Meta 는 받은 데이터를 자기 광고 최적화에도 쓴다. 그래서 처리 위탁이 아니라 제3자 제공으로 볼 여지가 있다. D-065 가 "법률 판단 미검증"을 남은 위험으로 적어 두었으니 코드 BLOCK 사유는 아니다. 처리방침 개정 공지 전에 판단을 한 줄 남길 것을 권한다. 같은 파일 112행의 Meta 보유기간 "Meta 의 정책에 따르며"는 28조의8 고지 항목(보유·이용 기간)으로 약하다.
8. **[축6 구조] 켜짐 조건이 세 곳에 따로 있다.** `GoogleAnalytics.tsx:35-41`, `MicrosoftClarity.tsx:213-218`, `meta-pixel.ts:36-46` 이다(같은 로직의 세 번째 복사). 다음에 "민감 경로 추가"나 "스테이징 E2E 플래그" 같은 변경이 생기면 세 파일을 모두 고쳐야 한다. 이번 diff 의 GA4만 내부 표식 처리가 다른 것도 이 분산에서 나왔다. 고치는 법: `isMeasurementActive(pathname, consent)` 한 곳을 만들고, 도구별 추가 조건(픽셀 ID, 내부 표식)만 각 파일에 둔다.
9. **[가독성] 낡은 주석과 렌더 중 부수효과.**
   - `meta-pixel.ts:2-4` "분석 동의 granted … GA4 Consent Mode 는 회장 미결정"과 `conversions.ts:1` "동의 후"는 D-065 와 반대 의미로 남아 있다.
   - `MicrosoftClarity.tsx:217` 이 렌더 중에 `syncInternalMarker()`(localStorage·쿠키 쓰기)를 부른다. `MetaPixel.tsx:14` → `isMetaPixelActive` 도 같다.
   - 스텁 `meta-pixel.ts:52-61` 이 공식 스니펫의 `window._fbq` 별칭을 만들지 않는다. 운영 로드는 미검증이며, MAJOR 수정 뒤 Events Manager 로 함께 확인할 것.

## 6축 판정

| 축 | 판정 |
|---|---|
| 1 승인 시안 이탈 | 해당 없음에 가까움. 화면 변경은 `/privacy` 토글 문구·버튼 2개뿐이고, 승인 시안이 아니라 D-065 가 계약이다. D-065 대조는 위 표. 배너 0(D-060② 유지) 확인 |
| 2 회귀 위험 | 지적 6건(MAJOR-1, MAJOR-2, MINOR-1~4) |
| 3 디자인 토큰 | 문제없음. 새 리터럴 없음(`rounded-[16px]` 등은 이번 diff 이전부터 있던 것) |
| 4 무기록 삭제 | 문제없음. 사라진 것은 "분석·국외 이전에 동의" 버튼 문구와 `clearAnalyticsConsent` 호출 3곳이다. 둘 다 8849403 메시지와 `docs/구현현황.md` 12-06 블록에 사유(D-065)가 있다 |
| 5 DB 안전 | 해당 없음. 마이그레이션 없음. `member.analytics_consent` 는 기존 컬럼이고 쓰기 경로도 기존과 같다 |
| 6 구조 | 지적 1건(MINOR-8). 800줄 넘는 파일 없음(최대 `privacy/page.tsx` 171줄), 계층 역방향 없음 |

## 셀프심문

- "PASS 를 줬다면 회장이 운영에서 처음 볼 문제는?"
  - Events Manager 에서 PageView 가 세션당 두 배로 찍히는 것(MAJOR-2).
  - 환전 신청 버튼 클릭에 폼 항목이 함께 들어온 이벤트(MAJOR-1).
  - 둘 다 BLOCK 에 넣었다.
- "MAJOR-1 이 틀렸다면?" Meta 가 계좌·전화 필드를 민감 항목으로 걸러 낼 가능성은 있다. 다만 공식 문서는 "relevant form fields" 를 보낸다고만 했고, 필터 기준은 공개하지 않았다. 처리방침이 "보내지 않습니다"라고 단정한 이상, 코드에서 끄는 것이 유일하게 검증 가능한 방법이다. MAJOR 를 유지한다.
- "MAJOR-2 의 초대 토큰 유출이 틀렸다면?" popstate 가 감지 대상인지는 확인하지 못했다. 그래서 그 부분은 미검증으로 표시했다. 다만 PageView 이중 집계는 공식 문서로 확인된다. 수정은 한 줄이라 MAJOR 를 유지한다.
- 레드팀(까다로운 개인정보 감독관 관점): "거부하면 끈다는데, 거부한 회원이 새 휴대폰에서 첫 화면을 열 때 조회 실패 한 번으로 측정된다." 이것이 MINOR-2 다. 빈도가 낮아 MAJOR 로 올리지 않았다.

## NEXT_RELEASE

- 초대 화면에서 토큰을 읽은 뒤 `history.replaceState` 로 주소에서 토큰을 빼기. GA4 향상된 측정의 기록 기반 페이지뷰와 Clarity 주소 기록까지 함께 막는다.
- GA4 관리자 화면의 내부 트래픽 필터 활성 상태 확인 기록.

## 벤치마크

- 참고: Meta 개발자 문서 Advanced(자동 설정)와 SPA 구현 가이드.
- 차용: init 앞 `autoConfig` false, `disablePushState` 로 자동 PageView 끄기.
- 다르게 한 것: Meta 는 disablePushState 를 권하지 않는다. 그 근거는 수동 PageView 가 없는 경우이고, 이 코드는 수동 PageView 가 민감 경로 차단을 맡고 있어 끄는 쪽이 맞다고 판단했다.
- https://developers.facebook.com/documentation/meta-pixel/advanced
- https://developers.facebook.com/docs/meta-pixel/implementation/tag_spa

REVIEW_VERDICT: BLOCK

SKILLS_USED: 없음
SKILLS_SKIPPED: review(gstack) — 이 역할은 "수정 금지"인데 그 스킬은 리뷰 뒤 자동 수정 흐름을 포함한다. 6축 형식은 code-reviewer 역할 정의가 정본이라 그것을 따랐다.
KNOWLEDGE_QUERY: 결정.md D-059·D-060·D-065(결정 원장), 웹 검색 1회(Meta 픽셀 autoConfig·disablePushState), 공식 문서 2건 조회
HITS_USED: D-065(계약 기준), Meta Advanced 문서(autoConfig 폼 항목 전송 원문), Meta SPA 가이드(disablePushState 원문)
HITS_REJECTED: 서드파티 래퍼(npm·nuxt) 기본값 설명 — 공식이 아니라서 쓰지 않음
CONFLICTS: Meta 는 disablePushState 비권장, 이 저장소의 민감 경로 차단 요구와 충돌. 저장소 요구를 우선함
SOURCES/MODEL: claude-opus-5-5 / web/src/lib/analytics/{consent,account-consent,meta-pixel,internal-marker,index,conversions}.ts, web/src/components/analytics/*.tsx, web/src/app/payment/success/PurchaseConversion.tsx, web/src/app/invite/[token]/page.tsx, web/src/components/cashout/CashoutRequestForm.tsx, web/next.config.ts, web/src/lib/copy/generated/app-privacy-page.ts, ~/.claude/standards/standard-dev.md §4
