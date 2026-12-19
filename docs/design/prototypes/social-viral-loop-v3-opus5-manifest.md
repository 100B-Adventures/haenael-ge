<!-- STAMP | line: v2 | 생성: 2026-12-11 01:06 KST | model: claude-opus-5-5 | agent: product-designer | 원본: social-viral-loop-v3-opus5.html (450,870바이트, 4,702줄) | 원본 sha256: 5956191b683ddf982c522fe28ea0af3c82772908c6c39a222f7a652a6650e7e6 | 라우트 대조: web/src/app (web 2.4.7 작업 트리) -->
# manifest: social-viral-loop-v3-opus5.html

**승인 뒤 수정됨**: 커밋 3142e9a1(2026-11-08)이 사업자 정보 이메일 줄바꿈(1449·1450·4492줄)과 커버리지 표(3074~3110줄)를 바꿨다. 상태 파일 표기는 draft 다.

본문은 Read 한 번을 넘는다. 이 파일을 끝까지 읽고 본문은 아래 줄 번호로 필요한 절만 연다. sha256 이 다르면 줄 번호를 다시 확인한다. 정본 근거 = `wiki/거버넌스/결정.md` D-049.

## 흐름 세 줄

1. 비회원: `landing` → `onboarding` → `login`. 공유 링크는 `goalpublic` → 응원 버튼 → `paysuccess`(실패 `payfail`) → `goalpublic`. 초대 링크는 `inviteaccept` → `friends`.
2. 회원 소셜: `home` → `friends` → `belong` → `mywordmap` 또는 `connect`(재초대). 업적은 `home`·`mypage` → `status`.
3. 회원 목표·돈: `home` → `goaldetail` → `cashout` → `cashstatus`. 내역은 `mypage` → `cashhistory` → `cashstatus`.

**본문에서 눌러도 이어지지 않는 곳**(구현 때 시안 동작으로 오해하지 말 것)
- `dopamine`·`inviteaccept`·`payfail`·`admin` 은 왼쪽 레일과 검수 콘솔로만 열린다. 화면 안에 들어가는 버튼이 없다.
- `login` 의 카카오 버튼은 `onboarding` 으로 간다(2774). 로그인 뒤 `home` 으로 가는 클릭이 없다.
- `goalpublic` 의 응원 버튼은 결제창 없이 바로 `paysuccess` 로 간다(2748).

## 화면 ID · 라우트 · 앵커

화면 = `section.screen#<id>` 26개(제품 화면 25 + 검수용 `coverage` 1). `파일.html#<id>` 로 바로 열린다. 줄 = section 시작 줄. 라우트는 전부 `web/src/app` 에 page.tsx 가 있음을 확인했고, 다른 경우만 적었다.

| id | 화면 | 라우트 | 줄 | 절 안 앵커 |
|---|---|---|---|---|
| home | 홈 | `/me` | 1759 | `.notif-dim` 1762, 목표 카드 커버 1791·1813·1841, `.home-add` 1833 |
| goaldetail | 목표 관리 | `/me/goal/[id]` | 1867 | `#gdCover` 1878, `#gdCoverPick` 1879, `#wordmapGd` 1890, `#cheerSearchForm` 1984 |
| mywordmap | 워드맵 전체 보기 | `/wordmap/[goalId]` | 2082 | `#wordmap3` 2098 |
| connect | 초대·연결 | `/invite` | 2129 | `.kprev`, `.share-row`, `.accepted` |
| inviteaccept | 초대 수락 | `/invite/[token]` | 2181 | |
| friends | 친구 목록 | `/friends` | 2210 | `#overList` 2297 |
| status | 업적 | `/me/achievements` | 2311 | `.ach-stage`, `.ach` |
| mypage | 마이페이지 | `/my` | 2371 | `#mpAva` 2395, `#mpAvaPick` 2404, `[data-cheerlog]` 2438·2455 |
| cashhistory | 환전 내역 | `/cashout/history` | 2508 | |
| belong | 친구 상세 | `/friends/[friendId]` | 2562 | `.bh-name`, `#wordmapBelong` 2599, `.reinvite` |
| dopamine | 응원 적립 순간 | `/wordmap/[goalId]` 위 오버레이(별도 page 없음) | 2631 | `#wordmap` 2649, `#wmCount` 2653, `#cheerBtn` 2655, `#guestFeed` 2657 |
| landing | 랜딩 | `/` | 2671 | `#wordmapLanding` 2681 |
| goalpublic | 공개 목표 | `/g/[slug]` | 2709 | `#gpSheet` 2713, `#wordmap2` 2730, `.gp-cta` 2747 |
| login | 로그인 시트 | page 없음. 서버 경로 `/auth/kakao/start`(route.ts) | 2762 | `.sheet-dim` 2769, `.kakao-btn` 2774 |
| onboarding | 온보딩 | `/onboarding` | 2783 | `.ob-prog`, `#obCover` 2799 |
| paysuccess | 결제 성공 | `/payment/success` | 2810 | `#paySuccessCheck` 2814 |
| payfail | 결제 실패 | `/payment/fail` | 2827 | |
| cashout | 환전 신청 | `/cashout` | 2844 | |
| cashstatus | 환전 상태 | `/cashout/status` | 2871 | `.step-row` |
| admin | 관리자 | `/admin` | 2899 | `.admin-sec`, `.admin-q` |
| how | 이용안내 | `/how` | 2941 | |
| terms | 이용약관 | `/terms` | 2961 | |
| privacy | 개인정보처리방침 | `/privacy` | 2985 | |
| business | 사업자 정보 | `/my/legal` | 3010 | 내용은 `BUSINESS_INFORMATION` 4465 |
| bannerupload | 배너 직접 올리기 | page 없음(커버 선택기에서 여는 상태) | 3034 | `#buEmpty` 3043, `#buCropWrap` 3047, `#buErr` 3058, `#buGrid` 3061 |
| coverage | 라우트 대조표(검수용) | 없음 | 3071 | |

**라우트 차이**: `web/src/app` 의 page.tsx 는 27개다. 시안 커버리지 표는 24개까지만 적혀 있어 `/updates`·`/auth/kakao/external`·`/auth/kakao/pending` 이 빠졌다. 세 라우트와 `/child-safety` 는 시안 화면이 없고, `/friends/[friendId]/wordmap` 은 전용 화면 없이 표에 "연결"로만 있다.

## 공통 앵커

| 무엇 | 줄 |
|---|---|
| 토큰 `:root` / 제품 프레임 `.frame`(390×844 고정) | 132 / 345 |
| 검수 셸: 왼쪽 레일 `aside.flowrail` / 콘솔 `.console` / 상태 토글 `#stateGrp` / 무대 `.stage` | 1514 / 1694 / 1740 / 1756 |
| 화면별 검수 메모 `REVIEW` / 모션 목록 `MOTION` | 3139 / 3472 |
| 화면 전환 `go(id)` / 상태 전환 `setState(st)` / 과다 목록 `renderOver()` | 3794 / 3817 / 3833 |
| 워드맵 배치 `wmCloudLayout` / 응원 적립 `dropWord` | 3709 / 4146 |
| 커버 8종 `COVER_PRESETS` / 선택기 `renderCoverPicker` | 3973 / 4008 |
| 환전 제출 `submitCashout` / 목표 저장 `saveGoalDetail` / 종료 `closeGoal` / 인라인 편집 `editInline` | 3879 / 3890 / 3910 / 3925 |
| 법적 고지 노출 표 `LEGAL_EXPOSURE` / 비회원 탭 미리보기 `GUEST_TEASER` | 4457 / 4519 |

## 상태 목록

- **데이터 토글**(`#stateGrp`): 아래 세 화면만 바뀐다. 해당 상태가 없는 화면은 정상으로 남는다.

| 화면 | 정상 | 희소·빈 | 콜드(0명) | 과다 |
|---|---|---|---|---|
| friends `[data-view]` | 2220 | 2257 | 2280 | 2295 |
| goaldetail `[data-view]` | 1905 | 없음 | 1994 | 2003 |
| mypage `[data-mypage-view]` | 2433 | 2468 | 없음 | 없음 |

- **비회원**: `landing`·`goalpublic` 하단 탭의 친구·초대·마이(`a[data-guest]`, 2698~2700·2753~2755)와 `inviteaccept` 의 친구·마이(2201·2203)를 누르면 미리보기 시트(`guestTeaser()` 4552)가 뜬다.
- **오버레이**: 알림 창(`toggleNotif` 4162), 공개 목표 시트(`#gpSheet`, `toggleReport` 3779), 커버 선택기, 아바타 선택기.
- **제출**: 환전·목표 저장은 `.submitting` 처리 뒤 결과. 목표 종료는 확인 창 뒤 `home`.
- **마이페이지 응원 기록**: 받은·보낸 전환(`switchCheerLog` 4083).
- **배너 올리기**: 미선택 · 자르기 · 용량 초과(10MB).
- **시안에 없음**: 전역 로딩·네트워크 오류 화면, 데스크톱 배치(`.frame` 이 390px 고정).

SOURCES/MODEL: claude-opus-5-5 · social-viral-loop-v3-opus5.html, web/src/app, wiki/거버넌스/결정.md D-049, git 3142e9a1
