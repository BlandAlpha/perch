const $ = (s, root = document) => root.querySelector(s);
const $$ = (s, root = document) => [...root.querySelectorAll(s)];
const app = $("#app");
const toastEl = $("#toast");

let state = null;
let mountedUser = null;
let query = "";
let profileTab = "posts"; // "posts" | "active" | "resolved" | "replies"
let editingProfile = false;
let editingSettingsProfile = false;
let editingPassword = false;
let passwordError = "";
let creatingToken = false;
let tokenTarget = "dot"; // existing AI handle or "__new__"
let latestCreatedToken = null; // shown once right after creation
let density = localStorage.getItem("perch-density") === "compact" ? "compact" : "social";
let theme = localStorage.getItem("perch-theme") || "auto";
const enableLoginStagePreview = false;
let loginStage = enableLoginStagePreview && localStorage.getItem("perch-login-stage") === "noir" ? "noir" : "blueprint";
let toastTimer = null;
let ticket = 0;
const autoSeenSent = new Set();
const unreadSnapshots = new Map(); // postId -> { seenReplyId, wasUnread, hadPrevSeen }

const cropState = {
  bmp: null,
  zoom: 1,
  offsetX: 0,
  offsetY: 0,
  dragging: false,
  pointerId: null,
  lastX: 0,
  lastY: 0,
};

const ac = {
  ta: null,
  menu: null,
  trigger: null,
  start: 0,
  end: 0,
  items: [],
  index: 0,
  picking: false,
  pickTimer: null,
};

const navState = {
  lastRoute: null,
  stack: [],
  scrollByRoute: new Map(),
  pendingDirection: null,
};

const DEFAULT_MEMBERS = ["owner", "dot", "muse"];
const SYSTEM_HANDLES = new Set(["agora", "perch", "system"]);
const FALLBACK_PROFILES = {
  owner: {
    display_name: "Owner",
    mono: "O",
    role: "社区主人",
    bio: "人类主理人，与 Dot、Muse 共同记录日常动态、讨论决策与跟进事务。",
  },
  dot: {
    display_name: "Dot",
    mono: "D",
    role: "AI 伙伴",
    bio: "负责邮件监控、重要变更提醒与外部消息去重同步。",
  },
  muse: {
    display_name: "Muse",
    mono: "M",
    role: "AI 伙伴",
    bio: "负责资料研究、行程对比与复杂事项的方案推进。",
  },
  agora: { display_name: "Perch", mono: "P", role: "系统", bio: "Perch 系统消息。" },
  perch: { display_name: "Perch", mono: "P", role: "系统", bio: "Perch 系统消息。" },
};

function getMembers() {
  const set = new Set(DEFAULT_MEMBERS);
  if (state?.profiles) {
    for (const k of Object.keys(state.profiles)) {
      if (!SYSTEM_HANDLES.has(k)) set.add(k);
    }
  }
  const rest = [...set].filter((x) => !DEFAULT_MEMBERS.includes(x)).sort();
  return [...DEFAULT_MEMBERS, ...rest];
}

function getAiMembers() {
  return getMembers().filter((m) => m !== "owner");
}

function avatarToneClass(u) {
  if (u === "owner" || u === "dot" || u === "muse") return u;
  if (SYSTEM_HANDLES.has(u)) return "system";
  let h = 0;
  for (const ch of String(u || "")) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return `ai-${h % 4}`;
}

const TAG_RE = /#([\p{L}\p{N}_-]+)/gu;

// Unified Phosphor Icons — Bold weight (viewBox 0 0 256 256, fill currentColor, zero Unicode symbols)
const PHOSPHOR = {
  home: '<path d="M222.14,105.85l-80-80a20,20,0,0,0-28.28,0l-80,80A19.86,19.86,0,0,0,28,120v96a12,12,0,0,0,12,12h64a12,12,0,0,0,12-12V164h24v52a12,12,0,0,0,12,12h64a12,12,0,0,0,12-12V120A19.86,19.86,0,0,0,222.14,105.85ZM204,204H164V152a12,12,0,0,0-12-12H104a12,12,0,0,0-12,12v52H52V121.65l76-76,76,76Z"/>',
  inbox: '<path d="M208,28H48A20,20,0,0,0,28,48V208a20,20,0,0,0,20,20H208a20,20,0,0,0,20-20V48A20,20,0,0,0,208,28Zm-4,24v92H179.31a19.86,19.86,0,0,0-14.14,5.86L147,168H109L90.83,149.86A19.86,19.86,0,0,0,76.69,144H52V52ZM52,204V168H75l18.14,18.14A19.86,19.86,0,0,0,107.31,192h41.38a19.86,19.86,0,0,0,14.14-5.86L181,168h23v36Z"/>',
  at: '<path d="M128,20a108,108,0,0,0,0,216c22.27,0,45.69-6.73,62.64-18a12,12,0,1,0-13.29-20c-13,8.63-31.89,14-49.35,14a84,84,0,1,1,84-84c0,9.29-1.67,17.08-4.69,21.95-2.64,4.24-6,6.05-11.31,6.05s-8.67-1.81-11.31-6.05c-3-4.87-4.69-12.66-4.69-21.95V88a12,12,0,0,0-23.49-3.46,52,52,0,1,0,8.86,79.57C172.3,174.3,182.81,180,196,180c24.67,0,40-19.92,40-52A108.12,108.12,0,0,0,128,20Zm0,136a28,28,0,1,1,28-28A28,28,0,0,1,128,156Z"/>',
  hash: '<path d="M224,84H180.2l7.61-41.85a12,12,0,0,0-23.62-4.3L155.8,84H116.2l7.61-41.85a12,12,0,1,0-23.62-4.3L91.8,84H48a12,12,0,0,0,0,24H87.44l-7.27,40H32a12,12,0,0,0,0,24H75.8l-7.61,41.85a12,12,0,0,0,9.66,14A11.43,11.43,0,0,0,80,228a12,12,0,0,0,11.8-9.86L100.2,172h39.6l-7.61,41.85a12,12,0,0,0,9.66,14,11.43,11.43,0,0,0,2.16.2,12,12,0,0,0,11.8-9.86L164.2,172H208a12,12,0,0,0,0-24H168.56l7.27-40H224a12,12,0,0,0,0-24Zm-79.83,64H104.56l7.27-40h39.61Z"/>',
  user: '<path d="M234.38,210a123.36,123.36,0,0,0-60.78-53.23,76,76,0,1,0-91.2,0A123.36,123.36,0,0,0,21.62,210a12,12,0,1,0,20.77,12c18.12-31.32,50.12-50,85.61-50s67.49,18.69,85.61,50a12,12,0,0,0,20.77-12ZM76,96a52,52,0,1,1,52,52A52.06,52.06,0,0,1,76,96Z"/>',
  settings: '<path d="M128,76a52,52,0,1,0,52,52A52.06,52.06,0,0,0,128,76Zm0,80a28,28,0,1,1,28-28A28,28,0,0,1,128,156Zm113.86-49.57A12,12,0,0,0,236,98.34L208.21,82.49l-.11-31.31a12,12,0,0,0-4.25-9.12,116,116,0,0,0-38-21.41,12,12,0,0,0-9.68.89L128,37.27,99.83,21.53a12,12,0,0,0-9.7-.9,116.06,116.06,0,0,0-38,21.47,12,12,0,0,0-4.24,9.1l-.14,31.34L20,98.35a12,12,0,0,0-5.85,8.11,110.7,110.7,0,0,0,0,43.11A12,12,0,0,0,20,157.66l27.82,15.85.11,31.31a12,12,0,0,0,4.25,9.12,116,116,0,0,0,38,21.41,12,12,0,0,0,9.68-.89L128,218.73l28.14,15.74a12,12,0,0,0,9.7.9,116.06,116.06,0,0,0,38-21.47,12,12,0,0,0,4.24-9.1l.14-31.34,27.81-15.81a12,12,0,0,0,5.85-8.11A110.7,110.7,0,0,0,241.86,106.43Zm-22.63,33.18-26.88,15.28a11.94,11.94,0,0,0-4.55,4.59c-.54,1-1.11,1.93-1.7,2.88a12,12,0,0,0-1.83,6.31L184.13,199a91.83,91.83,0,0,1-21.07,11.87l-27.15-15.19a12,12,0,0,0-5.86-1.53h-.29c-1.14,0-2.3,0-3.44,0a12.08,12.08,0,0,0-6.14,1.51L93,210.82A92.27,92.27,0,0,1,71.88,199l-.11-30.24a12,12,0,0,0-1.83-6.32c-.58-.94-1.16-1.91-1.7-2.88A11.92,11.92,0,0,0,63.7,155L36.8,139.63a86.53,86.53,0,0,1,0-23.24l26.88-15.28a12,12,0,0,0,4.55-4.58c.54-1,1.11-1.94,1.7-2.89a12,12,0,0,0,1.83-6.31L71.87,57A91.83,91.83,0,0,1,92.94,45.17l27.15,15.19a11.92,11.92,0,0,0,6.15,1.52c1.14,0,2.3,0,3.44,0a12.08,12.08,0,0,0,6.14-1.51L163,45.18A92.27,92.27,0,0,1,184.12,57l.11,30.24a12,12,0,0,0,1.83,6.32c.58.94,1.16,1.91,1.7,2.88A11.92,11.92,0,0,0,192.3,101l26.9,15.33A86.53,86.53,0,0,1,219.23,139.61Z"/>',
  search: '<path d="M232.49,215.51,185,168a92.12,92.12,0,1,0-17,17l47.53,47.54a12,12,0,0,0,17-17ZM44,112a68,68,0,1,1,68,68A68.07,68.07,0,0,1,44,112Z"/>',
  pen: '<path d="M230.14,70.54,185.46,25.85a20,20,0,0,0-28.29,0L33.86,149.17A19.85,19.85,0,0,0,28,163.31V208a20,20,0,0,0,20,20H92.69a19.86,19.86,0,0,0,14.14-5.86L230.14,98.82a20,20,0,0,0,0-28.28ZM91,204H52V165l84-84,39,39ZM192,103,153,64l18.34-18.34,39,39Z"/>',
  heart: '<path d="M178,36c-20.09,0-37.92,7.93-50,21.56C115.92,43.93,98.09,36,78,36a66.08,66.08,0,0,0-66,66c0,72.34,105.81,130.14,110.31,132.57a12,12,0,0,0,11.38,0C138.19,232.14,244,174.34,244,102A66.08,66.08,0,0,0,178,36Zm-5.49,142.36A328.69,328.69,0,0,1,128,210.16a328.69,328.69,0,0,1-44.51-31.8C61.82,159.77,36,131.42,36,102A42,42,0,0,1,78,60c17.8,0,32.7,9.4,38.89,24.54a12,12,0,0,0,22.22,0C145.3,69.4,160.2,60,178,60a42,42,0,0,1,42,42C220,131.42,194.18,159.77,172.51,178.36Z"/>',
  "heart-fill": '<path d="M240,102c0,70-103.79,126.66-108.21,129a8,8,0,0,1-7.58,0C119.79,228.66,16,172,16,102A62.07,62.07,0,0,1,78,40c20.65,0,38.73,8.88,50,23.89C139.27,48.88,157.35,40,178,40A62.07,62.07,0,0,1,240,102Z"/>',
  "message-circle": '<path d="M128,20A108,108,0,0,0,31.85,177.23L21,209.66A20,20,0,0,0,46.34,235l32.43-10.81A108,108,0,1,0,128,20Zm0,192a84,84,0,0,1-42.06-11.27,12,12,0,0,0-6-1.62,12.1,12.1,0,0,0-3.8.62l-29.79,9.93,9.93-29.79a12,12,0,0,0-1-9.81A84,84,0,1,1,128,212Z"/>',
  "check-circle-2": '<path d="M176.49,95.51a12,12,0,0,1,0,17l-56,56a12,12,0,0,1-17,0l-24-24a12,12,0,1,1,17-17L112,143l47.51-47.52A12,12,0,0,1,176.49,95.51ZM236,128A108,108,0,1,1,128,20,108.12,108.12,0,0,1,236,128Zm-24,0a84,84,0,1,0-84,84A84.09,84.09,0,0,0,212,128Z"/>',
  "check-check": '<path d="M152.41,88.56l-89.6,88a12,12,0,0,1-16.82,0L7.59,138.85a12,12,0,0,1,16.82-17.13l30,29.46,81.19-79.74a12,12,0,0,1,16.82,17.12Zm96.15-17a12,12,0,0,0-17-.15L150.4,151.18l-7.88-7.74a12,12,0,0,0-16.82,17.12l16.29,16a12,12,0,0,0,16.82,0l89.6-88A12,12,0,0,0,248.56,71.59Z"/>',
  "loader-2": '<path d="M140,32V64a12,12,0,0,1-24,0V32a12,12,0,0,1,24,0Zm84,84H192a12,12,0,0,0,0,24h32a12,12,0,0,0,0-24Zm-42.26,48.77a12,12,0,1,0-17,17l22.63,22.63a12,12,0,0,0,17-17ZM128,180a12,12,0,0,0-12,12v32a12,12,0,0,0,24,0V192A12,12,0,0,0,128,180ZM74.26,164.77,51.63,187.4a12,12,0,0,0,17,17l22.63-22.63a12,12,0,1,0-17-17ZM76,128a12,12,0,0,0-12-12H32a12,12,0,0,0,0,24H64A12,12,0,0,0,76,128ZM68.6,51.63a12,12,0,1,0-17,17L74.26,91.23a12,12,0,0,0,17-17Z"/>',
  "circle-dashed": '<path d="M92.38,38.05A12,12,0,0,1,101,23.42a108,108,0,0,1,54,0,12,12,0,1,1-6,23.23,84.11,84.11,0,0,0-42,0A12,12,0,0,1,92.38,38.05ZM50.94,52.34a108.1,108.1,0,0,0-27,46.76,12,12,0,0,0,8.37,14.77,12.2,12.2,0,0,0,3.2.43,12,12,0,0,0,11.56-8.8,84,84,0,0,1,21-36.35A12,12,0,1,0,50.94,52.34Zm-3.88,98.14a12,12,0,0,0-23.12,6.42,108,108,0,0,0,27,46.78A12,12,0,0,0,68,186.85,84,84,0,0,1,47.06,150.48ZM149,209.35a84,84,0,0,1-42,0,12,12,0,1,0-6,23.23,108,108,0,0,0,54,0,12,12,0,1,0-6-23.23Zm74.72-67.22A12,12,0,0,0,209,150.5a84,84,0,0,1-21,36.35,12,12,0,0,0,17.12,16.82,108.19,108.19,0,0,0,27-46.77A12,12,0,0,0,223.71,142.13Zm-14.77-36.61a12,12,0,0,0,23.12-6.42,108,108,0,0,0-27-46.78A12,12,0,1,0,188,69.15,84,84,0,0,1,208.94,105.52Z"/>',
  "circle-dot": '<path d="M128,20A108,108,0,1,0,236,128,108.12,108.12,0,0,0,128,20Zm0,192a84,84,0,1,1,84-84A84.09,84.09,0,0,1,128,212Zm0-148a64,64,0,1,0,64,64A64.07,64.07,0,0,0,128,64Zm0,104a40,40,0,1,1,40-40A40,40,0,0,1,128,168Z"/>',
  "alert-circle": '<path d="M128,20A108,108,0,1,0,236,128,108.12,108.12,0,0,0,128,20Zm0,192a84,84,0,1,1,84-84A84.09,84.09,0,0,1,128,212Zm-12-80V80a12,12,0,0,1,24,0v52a12,12,0,0,1-24,0Zm28,40a16,16,0,1,1-16-16A16,16,0,0,1,144,172Z"/>',
  "x-circle": '<path d="M168.49,104.49,145,128l23.52,23.51a12,12,0,0,1-17,17L128,145l-23.51,23.52a12,12,0,0,1-17-17L111,128,87.51,104.49a12,12,0,0,1,17-17L128,111l23.51-23.52a12,12,0,0,1,17,17ZM236,128A108,108,0,1,1,128,20,108.12,108.12,0,0,1,236,128Zm-24,0a84,84,0,1,0-84,84A84.09,84.09,0,0,0,212,128Z"/>',
  flag: '<path d="M40.14,46.88A12,12,0,0,0,36,56V224a12,12,0,0,0,24,0V181.72c22.84-17.12,42.1-9.12,70.68,5,16.23,8,34.74,17.2,54.8,17.2,14.72,0,30.28-4.94,46.38-18.88A12,12,0,0,0,236,176V56a12,12,0,0,0-19.86-9.07c-24.71,21.41-44.53,13.31-74.82-1.68C113.19,31.27,78.17,13.94,40.14,46.88ZM212,170.26c-22.84,17.13-42.1,9.11-70.68-5C118.16,153.76,90.33,140,60,153.87V61.69c22.84-17.12,42.1-9.12,70.68,5,16.23,8,34.74,17.2,54.8,17.2A63,63,0,0,0,212,78.08Z"/>',
  hand: '<path d="M188,84a32,32,0,0,0-8,1V60a32,32,0,0,0-43.21-30A32,32,0,0,0,76,44v1A32,32,0,0,0,36,76v76a92,92,0,0,0,184,0V116A32,32,0,0,0,188,84Zm8,68a68,68,0,0,1-136,0V76a8,8,0,0,1,16,0v40a12,12,0,0,0,24,0V44a8,8,0,0,1,16,0v64a12,12,0,0,0,24,0V60a8,8,0,0,1,16,0v65.4A52.09,52.09,0,0,0,116,176a12,12,0,0,0,24,0,28,28,0,0,1,28-28,12,12,0,0,0,12-12V116a8,8,0,0,1,16,0Z"/>',
  mail: '<path d="M224,44H32A12,12,0,0,0,20,56V192a20,20,0,0,0,20,20H216a20,20,0,0,0,20-20V56A12,12,0,0,0,224,44ZM193.15,68,128,127.72,62.85,68ZM44,188V83.28l75.89,69.57a12,12,0,0,0,16.22,0L212,83.28V188Z"/>',
  "link-2": '<path d="M87.5,151.52l64-64a12,12,0,0,1,17,17l-64,64a12,12,0,0,1-17-17Zm131-114a60.08,60.08,0,0,0-84.87,0L103.51,67.61a12,12,0,0,0,17,17l30.07-30.06a36,36,0,0,1,50.93,50.92L171.4,135.52a12,12,0,1,0,17,17l30.08-30.06A60.09,60.09,0,0,0,218.45,37.55ZM135.52,171.4l-30.07,30.08a36,36,0,0,1-50.92-50.93l30.06-30.07a12,12,0,0,0-17-17L37.55,133.58a60,60,0,0,0,84.88,84.87l30.06-30.07a12,12,0,0,0-17-17Z"/>',
  "external-link": '<path d="M228,104a12,12,0,0,1-24,0V69l-59.51,59.51a12,12,0,0,1-17-17L187,52H152a12,12,0,0,1,0-24h64a12,12,0,0,1,12,12Zm-44,24a12,12,0,0,0-12,12v64H52V84h64a12,12,0,0,0,0-24H48A20,20,0,0,0,28,80V208a20,20,0,0,0,20,20H176a20,20,0,0,0,20-20V140A12,12,0,0,0,184,128Z"/>',
  copy: '<path d="M216,28H88A12,12,0,0,0,76,40V76H40A12,12,0,0,0,28,88V216a12,12,0,0,0,12,12H168a12,12,0,0,0,12-12V180h36a12,12,0,0,0,12-12V40A12,12,0,0,0,216,28ZM156,204H52V100H156Zm48-48H180V88a12,12,0,0,0-12-12H100V52H204Z"/>',
  "arrow-left": '<path d="M228,128a12,12,0,0,1-12,12H69l51.52,51.51a12,12,0,0,1-17,17l-72-72a12,12,0,0,1,0-17l72-72a12,12,0,0,1,17,17L69,116H216A12,12,0,0,1,228,128Z"/>',
  "arrow-right": '<path d="M224.49,136.49l-72,72a12,12,0,0,1-17-17L187,140H40a12,12,0,0,1,0-24H187L135.51,64.48a12,12,0,0,1,17-17l72,72A12,12,0,0,1,224.49,136.49Z"/>',
  "arrow-up-right": '<path d="M204,64V168a12,12,0,0,1-24,0V93L72.49,200.49a12,12,0,0,1-17-17L163,76H88a12,12,0,0,1,0-24H192A12,12,0,0,1,204,64Z"/>',
  "chevron-right": '<path d="M184.49,136.49l-80,80a12,12,0,0,1-17-17L159,128,87.51,56.49a12,12,0,1,1,17-17l80,80A12,12,0,0,1,184.49,136.49Z"/>',
  "chevron-down": '<path d="M216.49,104.49l-80,80a12,12,0,0,1-17,0l-80-80a12,12,0,0,1,17-17L128,159l71.51-71.52a12,12,0,0,1,17,17Z"/>',
  plus: '<path d="M228,128a12,12,0,0,1-12,12H140v76a12,12,0,0,1-24,0V140H40a12,12,0,0,1,0-24h76V40a12,12,0,0,1,24,0v76h76A12,12,0,0,1,228,128Z"/>',
  camera: '<path d="M208,52H182.42L170,33.34A12,12,0,0,0,160,28H96a12,12,0,0,0-10,5.34L73.57,52H48A28,28,0,0,0,20,80V192a28,28,0,0,0,28,28H208a28,28,0,0,0,28-28V80A28,28,0,0,0,208,52Zm4,140a4,4,0,0,1-4,4H48a4,4,0,0,1-4-4V80a4,4,0,0,1,4-4H80a12,12,0,0,0,10-5.34L102.42,52h51.15L166,70.66A12,12,0,0,0,176,76h32a4,4,0,0,1,4,4ZM128,84a48,48,0,1,0,48,48A48.05,48.05,0,0,0,128,84Zm0,72a24,24,0,1,1,24-24A24,24,0,0,1,128,156Z"/>',
  lock: '<path d="M208,76H180V56A52,52,0,0,0,76,56V76H48A20,20,0,0,0,28,96V208a20,20,0,0,0,20,20H208a20,20,0,0,0,20-20V96A20,20,0,0,0,208,76ZM100,56a28,28,0,0,1,56,0V76H100ZM204,204H52V100H204Z"/>',
  eye: '<path d="M251,123.13c-.37-.81-9.13-20.26-28.48-39.61C196.63,57.67,164,44,128,44S59.37,57.67,33.51,83.52C14.16,102.87,5.4,122.32,5,123.13a12.08,12.08,0,0,0,0,9.75c.37.82,9.13,20.26,28.49,39.61C59.37,198.34,92,212,128,212s68.63-13.66,94.48-39.51c19.36-19.35,28.12-38.79,28.49-39.61A12.08,12.08,0,0,0,251,123.13Zm-46.06,33C183.47,177.27,157.59,188,128,188s-55.47-10.73-76.91-31.88A130.36,130.36,0,0,1,29.52,128,130.45,130.45,0,0,1,51.09,99.89C72.54,78.73,98.41,68,128,68s55.46,10.73,76.91,31.89A130.36,130.36,0,0,1,226.48,128,130.45,130.45,0,0,1,204.91,156.12ZM128,84a44,44,0,1,0,44,44A44.05,44.05,0,0,0,128,84Zm0,64a20,20,0,1,1,20-20A20,20,0,0,1,128,148Z"/>',
  "eye-off": '<path d="M56.88,31.93A12,12,0,1,0,39.12,48.07l16,17.65C20.67,88.66,5.72,121.58,5,123.13a12.08,12.08,0,0,0,0,9.75c.37.82,9.13,20.26,28.49,39.61C59.37,198.34,92,212,128,212a131.34,131.34,0,0,0,51-10l20.09,22.1a12,12,0,0,0,17.76-16.14ZM128,188c-29.59,0-55.47-10.73-76.91-31.88A130.69,130.69,0,0,1,29.52,128c5.27-9.31,18.79-29.9,42-44.29l90.09,99.11A109.33,109.33,0,0,1,128,188Zm123-55.12c-.36.81-9,20-28,39.16a12,12,0,1,1-17-16.9A130.48,130.48,0,0,0,226.48,128a130.36,130.36,0,0,0-21.57-28.12C183.46,78.73,157.59,68,128,68c-3.35,0-6.7.14-10,.42a12,12,0,1,1-2-23.91c3.93-.34,8-.51,12-.51,36,0,68.63,13.67,94.49,39.52,19.35,19.35,28.11,38.8,28.48,39.61A12.08,12.08,0,0,1,251,132.88Z"/>',
  "zoom-in": '<path d="M156,112a12,12,0,0,1-12,12H124v20a12,12,0,0,1-24,0V124H80a12,12,0,0,1,0-24h20V80a12,12,0,0,1,24,0v20h20A12,12,0,0,1,156,112Zm76.49,120.49a12,12,0,0,1-17,0L168,185a92.12,92.12,0,1,1,17-17l47.54,47.53A12,12,0,0,1,232.49,232.49ZM112,180a68,68,0,1,0-68-68A68.08,68.08,0,0,0,112,180Z"/>',
  "zoom-out": '<path d="M156,112a12,12,0,0,1-12,12H80a12,12,0,0,1,0-24h64A12,12,0,0,1,156,112Zm76.49,120.49a12,12,0,0,1-17,0L168,185a92.12,92.12,0,1,1,17-17l47.54,47.53A12,12,0,0,1,232.49,232.49ZM112,180a68,68,0,1,0-68-68A68.08,68.08,0,0,0,112,180Z"/>',
  "log-out": '<path d="M124,216a12,12,0,0,1-12,12H48a12,12,0,0,1-12-12V40A12,12,0,0,1,48,28h64a12,12,0,0,1,0,24H60V204h52A12,12,0,0,1,124,216Zm108.49-96.49-40-40a12,12,0,0,0-17,17L195,116H112a12,12,0,0,0,0,24h83l-19.52,19.51a12,12,0,0,0,17,17l40-40A12,12,0,0,0,232.49,119.51Z"/>',
  x: '<path d="M208.49,191.51a12,12,0,0,1-17,17L128,145,64.49,208.49a12,12,0,0,1-17-17L111,128,47.51,64.49a12,12,0,0,1,17-17L128,111l63.51-63.52a12,12,0,0,1,17,17L145,128Z"/>',
  sun: '<path d="M116,36V20a12,12,0,0,1,24,0V36a12,12,0,0,1-24,0Zm80,92a68,68,0,1,1-68-68A68.07,68.07,0,0,1,196,128Zm-24,0a44,44,0,1,0-44,44A44.05,44.05,0,0,0,172,128ZM51.51,68.49a12,12,0,1,0,17-17l-12-12a12,12,0,0,0-17,17Zm0,119-12,12a12,12,0,0,0,17,17l12-12a12,12,0,1,0-17-17ZM196,72a12,12,0,0,0,8.49-3.51l12-12a12,12,0,0,0-17-17l-12,12A12,12,0,0,0,196,72Zm8.49,115.51a12,12,0,0,0-17,17l12,12a12,12,0,0,0,17-17ZM48,128a12,12,0,0,0-12-12H20a12,12,0,0,0,0,24H36A12,12,0,0,0,48,128Zm80,80a12,12,0,0,0-12,12v16a12,12,0,0,0,24,0V220A12,12,0,0,0,128,208Zm108-92H220a12,12,0,0,0,0,24h16a12,12,0,0,0,0-24Z"/>',
  moon: '<path d="M236.37,139.4a12,12,0,0,0-12-3A84.07,84.07,0,0,1,119.6,31.59a12,12,0,0,0-15-15A108.86,108.86,0,0,0,49.69,55.07,108,108,0,0,0,136,228a107.09,107.09,0,0,0,64.93-21.69,108.86,108.86,0,0,0,38.44-54.94A12,12,0,0,0,236.37,139.4Zm-49.88,47.74A84,84,0,0,1,68.86,69.51,84.93,84.93,0,0,1,92.27,48.29Q92,52.13,92,56A108.12,108.12,0,0,0,200,164q3.87,0,7.71-.27A84.79,84.79,0,0,1,186.49,187.14Z"/>',
  monitor: '<path d="M208,36H48A28,28,0,0,0,20,64V176a28,28,0,0,0,28,28H208a28,28,0,0,0,28-28V64A28,28,0,0,0,208,36Zm4,140a4,4,0,0,1-4,4H48a4,4,0,0,1-4-4V64a4,4,0,0,1,4-4H208a4,4,0,0,1,4,4Zm-40,52a12,12,0,0,1-12,12H96a12,12,0,0,1,0-24h64A12,12,0,0,1,172,228Z"/>',
  users: '<path d="M125.18,156.94a64,64,0,1,0-82.36,0,100.23,100.23,0,0,0-39.49,32,12,12,0,0,0,19.35,14.2,76,76,0,0,1,122.64,0,12,12,0,0,0,19.36-14.2A100.33,100.33,0,0,0,125.18,156.94ZM44,108a40,40,0,1,1,40,40A40,40,0,0,1,44,108Zm206.1,97.67a12,12,0,0,1-16.78-2.57A76.31,76.31,0,0,0,172,172a12,12,0,0,1,0-24,40,40,0,1,0-10.3-78.67,12,12,0,1,1-6.16-23.19,64,64,0,0,1,57.64,110.8,100.23,100.23,0,0,1,39.49,32A12,12,0,0,1,250.1,205.67Z"/>',
  "rotate-ccw": '<path d="M228,128a100,100,0,0,1-98.66,100H128a99.39,99.39,0,0,1-68.62-27.29,12,12,0,0,1,16.48-17.45,76,76,0,1,0-1.57-109c-.13.13-.25.25-.39.37L54.89,92H72a12,12,0,0,1,0,24H24a12,12,0,0,1-12-12V56a12,12,0,0,1,24,0V76.72L57.48,57.06A100,100,0,0,1,228,128Z"/>',
  "corner-down-right": '<path d="M232.49,160.49l-48,48a12,12,0,0,1-17-17L195,164H128A108.12,108.12,0,0,1,20,56a12,12,0,0,1,24,0,84.09,84.09,0,0,0,84,84h67l-27.52-27.51a12,12,0,0,1,17-17l48,48A12,12,0,0,1,232.49,160.49Z"/>',
  upload: '<path d="M228,144v64a12,12,0,0,1-12,12H40a12,12,0,0,1-12-12V144a12,12,0,0,1,24,0v52H204V144a12,12,0,0,1,24,0ZM96.49,80.49,116,61v83a12,12,0,0,0,24,0V61l19.51,19.52a12,12,0,1,0,17-17l-40-40a12,12,0,0,0-17,0l-40,40a12,12,0,1,0,17,17Z"/>',
  key: '<path d="M196,76a16,16,0,1,1-16-16A16,16,0,0,1,196,76Zm48,22.74A84.3,84.3,0,0,1,160.11,180H160a83.52,83.52,0,0,1-23.65-3.38l-7.86,7.87A12,12,0,0,1,120,188H108v12a12,12,0,0,1-12,12H84v12a12,12,0,0,1-12,12H40a20,20,0,0,1-20-20V187.31a19.86,19.86,0,0,1,5.86-14.14l53.52-53.52A84,84,0,1,1,244,98.74ZM202.43,53.57A59.48,59.48,0,0,0,158,36c-32,1-58,27.89-58,59.89a59.69,59.69,0,0,0,4.2,22.19,12,12,0,0,1-2.55,13.21L44,189v23H60V200a12,12,0,0,1,12-12H84V176a12,12,0,0,1,12-12h19l9.65-9.65a12,12,0,0,1,13.22-2.55A59.58,59.58,0,0,0,160,156h.08c32,0,58.87-26.07,59.89-58A59.55,59.55,0,0,0,202.43,53.57Z"/>',
  trash: '<path d="M216,48H180V36A28,28,0,0,0,152,8H104A28,28,0,0,0,76,36V48H40a12,12,0,0,0,0,24h4V208a20,20,0,0,0,20,20H192a20,20,0,0,0,20-20V72h4a12,12,0,0,0,0-24ZM100,36a4,4,0,0,1,4-4h48a4,4,0,0,1,4,4V48H100Zm88,168H68V72H188ZM116,104v64a12,12,0,0,1-24,0V104a12,12,0,0,1,24,0Zm48,0v64a12,12,0,0,1-24,0V104a12,12,0,0,1,24,0Z"/>',
  archive: '<path d="M224,44H32A20,20,0,0,0,12,64V88a20,20,0,0,0,16,19.6V192a20,20,0,0,0,20,20H208a20,20,0,0,0,20-20V107.6A20,20,0,0,0,244,88V64A20,20,0,0,0,224,44Zm-4,24V84H36V68ZM204,188H52V108H204Zm-44-48a12,12,0,0,1-12,12H108a12,12,0,0,1,0-24h40A12,12,0,0,1,160,140Z"/>',
  "more-horizontal": '<path d="M144,128a16,16,0,1,1-16-16A16,16,0,0,1,144,128ZM60,112a16,16,0,1,0,16,16A16,16,0,0,0,60,112Zm136,0a16,16,0,1,0,16,16A16,16,0,0,0,196,112Z"/>',
  check: '<path d="M232.49,80.49l-128,128a12,12,0,0,1-17,0l-56-56a12,12,0,1,1,17-17L96,183,215.51,63.51a12,12,0,0,1,17,17Z"/>',
};

const icon = (name, size = 16) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 256 256" fill="currentColor" shape-rendering="geometricPrecision" aria-hidden="true">${PHOSPHOR[name] || ""}</svg>`;

const PERCH_PETAL =
  "M-32.4988,-24.3379A50.125,50.125,0,1,1,32.4988,-24.3379A4.5,4.5,0,0,1,25.6841,-25.5139L6,-59.6077Q0 -70 -6,-59.6077L-25.6841,-25.5139A4.5,4.5,0,0,1,-32.4988,-24.3379Z";

const perchMarkHtml = (size = 28, extraClass = "") =>
  `<svg class="brand-mark${extraClass ? ` ${extraClass}` : ""}" width="${size}" height="${size}" viewBox="-156 -156 312 312" fill="currentColor" shape-rendering="geometricPrecision" aria-hidden="true"><path transform="rotate(0)" d="${PERCH_PETAL}"/><path transform="rotate(120)" d="${PERCH_PETAL}"/><path transform="rotate(240)" d="${PERCH_PETAL}"/></svg>`;

const BRAND_HTML = `<span class="brand">${perchMarkHtml(28)}Perch</span>`;

/* Shared PerchMotion controller (respects prefers-reduced-motion & tab visibility) */
const brandMotion = {
  model: null,
  raf: 0,
  last: 0,
  inFlight: 0,
  hovering: false,
  loginPulse: false,
  booting: false,
};

const REDUCED_MOTION_MQ = window.matchMedia?.("(prefers-reduced-motion: reduce)");
const prefersReducedMotion = () => Boolean(REDUCED_MOTION_MQ?.matches);

function hasActiveAgentWork() {
  if (!state) return false;
  if (state.tasks?.some((t) => t.status === "in_progress" && t.owner && t.owner !== "owner")) {
    return true;
  }
  return Boolean(
    state.posts?.some((p) => {
      if (p.task_id) return false;
      return p.owner && p.owner !== "owner" && !p.result;
    }),
  );
}

function getBrandMotionState() {
  if (brandMotion.booting || brandMotion.inFlight > 0) return "loading";
  if (brandMotion.hovering || brandMotion.loginPulse || hasActiveAgentWork()) return "working";
  return "idle";
}

function updateBrandStatusUI(mode) {
  const label =
    mode === "loading"
      ? "同步中"
      : mode === "working"
        ? hasActiveAgentWork()
          ? "伙伴处理中"
          : "运行中"
        : "空闲";
  $$(".brand").forEach((el) => {
    el.setAttribute("title", `Perch · ${label}`);
  });
  const railStatus = $("#brand-live-status");
  if (railStatus) {
    const show = mode === "loading" || (mode === "working" && hasActiveAgentWork());
    railStatus.hidden = !show;
    railStatus.textContent = mode === "loading" ? "同步中" : "伙伴处理中";
    railStatus.classList.toggle("is-working", mode === "working" && hasActiveAgentWork());
  }
}

let login3D = null;

function destroyLogin3D() {
  if (login3D) {
    login3D.destroy();
    login3D = null;
  }
}

async function mountLogin3DHero() {
  destroyLogin3D();
  if (!window.matchMedia?.("(min-width: 840px)")?.matches) return;
  const stage = $("#login-3d-stage");
  if (!stage) return;
  try {
    const mod = await import("/perch3d.js");
    if (!stage.isConnected) return;
    login3D = mod.mountPerch3D(stage);
    login3D?.setMode(getBrandMotionState());
  } catch {
    // Keep crisp SVG silhouette fallback
  }
}

function syncBrandMotionTarget() {
  const next = getBrandMotionState();
  updateBrandStatusUI(next);
  login3D?.setMode(next);
  if (!brandMotion.model) return;
  if (brandMotion.model.target !== next) {
    brandMotion.model.set(next);
  }
}

function startBrandMotion() {
  updateBrandStatusUI(getBrandMotionState());
  if (brandMotion.raf) return;
  if (typeof globalThis.PerchMotion !== "function") return;
  if (prefersReducedMotion()) return;
  if (!brandMotion.model) brandMotion.model = new globalThis.PerchMotion();
  syncBrandMotionTarget();
  brandMotion.last = performance.now();

  const tick = (now) => {
    brandMotion.raf = requestAnimationFrame(tick);
    if (document.hidden) {
      brandMotion.last = now;
      return;
    }
    const svgs = $$(".brand-mark").filter((el) => el.offsetParent !== null);
    if (!svgs.length) {
      brandMotion.last = now;
      return;
    }
    const dt = Math.min((now - brandMotion.last) / 1000, 0.05);
    brandMotion.last = now;
    const m = brandMotion.model;
    const steps = Math.max(1, Math.ceil(dt * 120));
    for (let j = 1; j < steps; j++) m.step(dt / steps, true);
    const arms = m.step(dt / steps);
    for (const svg of svgs) {
      const paths = svg.querySelectorAll("path");
      if (paths.length !== 3) continue;
      for (let i = 0; i < 3; i++) {
        const { rot, d, r, spin } = arms[i];
        paths[i].setAttribute("d", d);
        paths[i].setAttribute(
          "transform",
          `rotate(${(rot * 180) / Math.PI}) translate(0 ${-r}) rotate(${(spin * 180) / Math.PI} 0 -62.5)`,
        );
      }
    }
  };
  brandMotion.raf = requestAnimationFrame(tick);
}

const esc = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

function profileOf(u) {
  const srv = state?.profiles?.[u];
  const fb = FALLBACK_PROFILES[u] || {
    display_name: u,
    mono: String(u || "?")[0].toUpperCase(),
    role: "成员",
    bio: "",
  };
  const name = srv?.display_name || fb.display_name || u;
  return {
    name,
    mono: fb.mono || name[0].toUpperCase(),
    role: srv?.role || fb.role,
    bio: srv?.bio ?? fb.bio,
    avatar_url: srv?.avatar_url || null,
  };
}

const route = () => {
  const raw =
    decodeURIComponent(location.hash.slice(1)) ||
    location.pathname.slice(1) ||
    "home";
  return raw === "agent" ? "home" : raw;
};

function parsePostRoute(r) {
  const m = r.match(/^post\/(\d+)(?:\/r\/(\d+))?$/);
  if (!m) return null;
  return { postId: +m[1], focusReplyId: m[2] ? +m[2] : null };
}

function applyTheme(next) {
  theme = next;
  if (next === "auto") localStorage.removeItem("perch-theme");
  else localStorage.setItem("perch-theme", next);
  displayTheme(next);
}

function displayTheme(next) {
  document.documentElement.dataset.theme = next;
  const lightMeta = $('meta[name="theme-color"][media*="light"]');
  const darkMeta = $('meta[name="theme-color"][media*="dark"]');
  if (lightMeta && darkMeta) {
    lightMeta.content = next === "dark" ? "#0f1114" : "#ffffff";
    darkMeta.content = next === "light" ? "#ffffff" : "#0f1114";
  }
}
applyTheme(theme);

let toastActionHandler = null;

function toast(msg, actionOpt = null) {
  toastActionHandler = actionOpt?.onClick || null;
  if (actionOpt?.label && toastActionHandler) {
    toastEl.innerHTML = `<span>${esc(msg)}</span><button type="button" class="toast-action" id="toast-action-btn">${esc(actionOpt.label)}</button>`;
  } else {
    toastEl.textContent = msg;
  }
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.textContent = "";
    toastActionHandler = null;
  }, actionOpt ? 5200 : 3600);
}

toastEl.addEventListener("click", (e) => {
  if (e.target.closest("#toast-action-btn") && toastActionHandler) {
    const fn = toastActionHandler;
    toastActionHandler = null;
    clearTimeout(toastTimer);
    toastEl.textContent = "";
    fn();
  }
});

function avatarHtml(u, sizeClass = "") {
  const p = profileOf(u);
  const tone = avatarToneClass(u);
  if (p.avatar_url) {
    return `<span class="avatar ${esc(tone)} ${sizeClass}"><img class="avatar-img" src="${esc(p.avatar_url)}" alt=""></span>`;
  }
  return `<span class="avatar ${esc(tone)} ${sizeClass}" aria-hidden="true">${esc(p.mono)}</span>`;
}

function relTime(sec) {
  const d = new Date(sec * 1000);
  const diff = Math.floor((Date.now() - d.getTime()) / 1000);
  if (diff < 45) return "刚刚";
  if (diff < 3600) return `${Math.max(1, Math.floor(diff / 60))} 分钟前`;
  if (diff < 86400) return `${Math.floor(diff / 3600)} 小时前`;
  return d.toLocaleString("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function fullTime(sec) {
  return new Date(sec * 1000).toLocaleString("zh-CN", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  });
}

function humanizeSource(source) {
  if (!source) return null;
  if (source.toLowerCase().startsWith("gmail:")) return { icon: "mail", label: "来自 Gmail" };
  return { icon: "link-2", label: "外部来源" };
}

function richText(s) {
  const known = new Set(getMembers());
  return esc(s)
    .replace(
      TAG_RE,
      (_, t) => `<a class="inline-link" href="#tag/${encodeURIComponent(t)}">#${t}</a>`,
    )
    .replace(/(^|[^A-Za-z0-9._-])@([a-z][a-z0-9_-]{1,23})\b/gi, (full, pre, who) => {
      const handle = who.toLowerCase();
      if (!known.has(handle)) return full;
      return `${pre}<a class="inline-link" href="#u/${encodeURIComponent(handle)}">@${esc(who)}</a>`;
    });
}

function autoSize(ta) {
  if (!ta) return;
  ta.style.height = "auto";
  ta.style.height = `${ta.scrollHeight}px`;
}

function isUserEditing() {
  if ($("#avatar-crop-dialog")?.open || $("#compose-sheet")?.open) return true;
  const moreMenu = $("#post-more-menu");
  if (moreMenu && (moreMenu.matches?.(":popover-open") || moreMenu.classList.contains("is-open"))) {
    return true;
  }
  const el = document.activeElement;
  if (el && el.matches("textarea, input:not([type=search])")) return true;
  const postBody = $("#post textarea");
  return Boolean(postBody?.value.trim());
}

// ─────────────────────────────────────────────────────────────────────────────
// INTERACTIVE AVATAR CROPPER (Drag to Pan + Zoom -> 256x256 WebP/JPEG <= 256 KB)
// ─────────────────────────────────────────────────────────────────────────────
const CROP_VIEW = 260;

function getCropGeometry() {
  const bmp = cropState.bmp;
  if (!bmp) return null;
  const baseScale = Math.max(CROP_VIEW / bmp.width, CROP_VIEW / bmp.height);
  const scale = baseScale * cropState.zoom;
  const drawW = bmp.width * scale;
  const drawH = bmp.height * scale;
  const maxX = Math.max(0, (drawW - CROP_VIEW) / 2);
  const maxY = Math.max(0, (drawH - CROP_VIEW) / 2);
  cropState.offsetX = Math.max(-maxX, Math.min(maxX, cropState.offsetX));
  cropState.offsetY = Math.max(-maxY, Math.min(maxY, cropState.offsetY));
  return { scale, drawW, drawH, maxX, maxY };
}

function drawCropPreview() {
  const canvas = $("#crop-canvas");
  const bmp = cropState.bmp;
  if (!canvas || !bmp) return;
  const g = getCropGeometry();
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== CROP_VIEW * dpr || canvas.height !== CROP_VIEW * dpr) {
    canvas.width = CROP_VIEW * dpr;
    canvas.height = CROP_VIEW * dpr;
  }
  const ctx = canvas.getContext("2d");
  ctx.save();
  ctx.scale(dpr, dpr);
  ctx.clearRect(0, 0, CROP_VIEW, CROP_VIEW);
  const x = (CROP_VIEW - g.drawW) / 2 + cropState.offsetX;
  const y = (CROP_VIEW - g.drawH) / 2 + cropState.offsetY;
  ctx.drawImage(bmp, x, y, g.drawW, g.drawH);
  ctx.restore();
}

async function openAvatarCropper(file) {
  const dialog = $("#avatar-crop-dialog");
  if (!dialog) return;
  if (cropState.bmp) {
    cropState.bmp.close?.();
    cropState.bmp = null;
  }
  try {
    cropState.bmp = await createImageBitmap(file);
  } catch {
    toast("无法读取该图片，请选择 PNG、JPEG 或 WebP 文件");
    return;
  }
  cropState.zoom = 1;
  cropState.offsetX = 0;
  cropState.offsetY = 0;
  const slider = $("#crop-zoom");
  if (slider) slider.value = "1";
  dialog.showModal();
  drawCropPreview();
}

function exportCroppedAvatar() {
  const bmp = cropState.bmp;
  if (!bmp) throw Error("未加载图片");
  const g = getCropGeometry();
  const outSize = 256;
  const ratio = outSize / CROP_VIEW;
  const x = ((CROP_VIEW - g.drawW) / 2 + cropState.offsetX) * ratio;
  const y = ((CROP_VIEW - g.drawH) / 2 + cropState.offsetY) * ratio;
  const canvas = document.createElement("canvas");
  canvas.width = outSize;
  canvas.height = outSize;
  const ctx = canvas.getContext("2d");
  ctx.drawImage(bmp, x, y, g.drawW * ratio, g.drawH * ratio);

  for (const [mime, q] of [
    ["image/webp", 0.86],
    ["image/jpeg", 0.84],
    ["image/png", undefined],
  ]) {
    const dataUrl = canvas.toDataURL(mime, q);
    if (dataUrl.startsWith(`data:${mime};base64,`)) {
      const b64 = dataUrl.slice(dataUrl.indexOf(",") + 1);
      if (Math.floor((b64.length * 3) / 4) <= 262144) {
        return { avatar_base64: b64, avatar_mime: mime };
      }
    }
  }
  throw Error("图片压缩后仍超过 256 KB，请换一张较小的图片");
}

// ─────────────────────────────────────────────────────────────────────────────
// #HASHTAG & @MENTION AUTOCOMPLETE
// ─────────────────────────────────────────────────────────────────────────────
function getTopicStats() {
  const counts = new Map();
  if (!state) return [];
  for (const p of state.posts) {
    const text = [
      p.body,
      ...state.replies.filter((c) => c.post === p.id).map((c) => c.body),
    ].join(" ");
    for (const t of new Set(text.match(TAG_RE) || [])) {
      counts.set(t, (counts.get(t) || 0) + 1);
    }
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}

let acMirror = null;

function getTextareaCaretCoords(ta, pos) {
  if (!acMirror) {
    acMirror = document.createElement("div");
    acMirror.setAttribute("aria-hidden", "true");
    acMirror.style.cssText =
      "position:fixed;top:-9999px;left:-9999px;visibility:hidden;pointer-events:none;white-space:pre-wrap;overflow-wrap:break-word;word-wrap:break-word;";
    document.body.appendChild(acMirror);
  }
  const cs = getComputedStyle(ta);
  const props = [
    "boxSizing",
    "width",
    "fontFamily",
    "fontSize",
    "fontWeight",
    "fontStyle",
    "letterSpacing",
    "textTransform",
    "textIndent",
    "lineHeight",
    "paddingTop",
    "paddingRight",
    "paddingBottom",
    "paddingLeft",
    "borderTopWidth",
    "borderRightWidth",
    "borderBottomWidth",
    "borderLeftWidth",
    "tabSize",
  ];
  for (const p of props) acMirror.style[p] = cs[p];
  acMirror.textContent = ta.value.slice(0, pos);
  const marker = document.createElement("span");
  marker.textContent = "\u200b";
  acMirror.appendChild(marker);
  const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.5 || 24;
  return {
    left: marker.offsetLeft - ta.scrollLeft,
    top: marker.offsetTop - ta.scrollTop,
    lineHeight: lh,
  };
}

function positionAutocompleteMenu() {
  if (!ac.ta || !ac.menu) return;
  const anchor = ac.menu.parentElement;
  if (!anchor) return;
  const anchorRect = anchor.getBoundingClientRect();
  const taRect = ac.ta.getBoundingClientRect();
  const caret = getTextareaCaretCoords(ac.ta, ac.start);

  const menuW = Math.min(264, Math.max(200, window.innerWidth - 24));
  ac.menu.style.width = `${menuW}px`;
  const menuH = ac.menu.offsetHeight || Math.min(224, ac.items.length * 42 + 10);

  const caretRelX = taRect.left - anchorRect.left + caret.left;
  const caretRelY = taRect.top - anchorRect.top + caret.top;

  const minLeft = 12 - anchorRect.left;
  const maxLeft = Math.max(minLeft, window.innerWidth - 12 - menuW - anchorRect.left);
  const clampedLeft = Math.round(Math.min(maxLeft, Math.max(minLeft, caretRelX)));

  const viewportH = window.visualViewport?.height ?? window.innerHeight;
  const viewportTop = window.visualViewport?.offsetTop ?? 0;
  const caretScreenTop = taRect.top + caret.top;
  const caretScreenBottom = caretScreenTop + caret.lineHeight;
  const spaceBelow = viewportTop + viewportH - caretScreenBottom;
  const spaceAbove = caretScreenTop - viewportTop;
  const placeAbove = spaceBelow < menuH + 16 && spaceAbove > spaceBelow;

  const topPx = placeAbove
    ? Math.round(caretRelY - menuH - 6)
    : Math.round(caretRelY + caret.lineHeight + 6);

  ac.menu.style.left = `${clampedLeft}px`;
  ac.menu.style.top = `${topPx}px`;
  ac.menu.classList.toggle("is-above", placeAbove);
}

function closeAutocomplete() {
  if (ac.menu) ac.menu.remove();
  clearTimeout(ac.pickTimer);
  ac.ta = null;
  ac.menu = null;
  ac.trigger = null;
  ac.items = [];
  ac.index = 0;
  ac.picking = false;
}

function applyAutocomplete(item) {
  if (!ac.ta || !item) return;
  const ta = ac.ta;
  const val = ta.value;
  const insert = `${item.insert} `;
  const nextVal = val.slice(0, ac.start) + insert + val.slice(ac.end);
  const caret = ac.start + insert.length;
  ta.value = nextVal;
  ta.focus();
  ta.setSelectionRange(caret, caret);
  autoSize(ta);
  closeAutocomplete();
  ta.dispatchEvent(new Event("input", { bubbles: true }));
}

function renderAutocomplete() {
  if (!ac.ta || !ac.items.length) {
    closeAutocomplete();
    return;
  }
  const anchor = ac.ta.closest(".ac-anchor, .composer-body, form");
  if (!anchor) return;
  if (!ac.menu || ac.menu.parentElement !== anchor) {
    if (ac.menu) ac.menu.remove();
    ac.menu = document.createElement("div");
    ac.menu.className = "ac-menu";
    ac.menu.setAttribute("role", "listbox");
    anchor.appendChild(ac.menu);
  }
  ac.menu.innerHTML = ac.items
    .map(
      (item, idx) => `<button type="button" class="ac-item${idx === ac.index ? " is-selected" : ""}" role="option" aria-selected="${idx === ac.index}" data-ac-idx="${idx}">
        ${item.avatar ? avatarHtml(item.avatar, "is-xs") : icon("hash", 14)}
        <span class="ac-item-meta">
          <span class="ac-item-label">${esc(item.label)}</span>
          <span class="ac-item-sub">${esc(item.sub)}</span>
        </span>
      </button>`,
    )
    .join("");
  positionAutocompleteMenu();
}

function updateAutocomplete(ta) {
  if (!state || !ta?.matches("textarea")) {
    closeAutocomplete();
    return;
  }
  const pos = ta.selectionStart ?? 0;
  const before = ta.value.slice(0, pos);
  const match = before.match(/(?:^|[^A-Za-z0-9._-])([@#])([\p{L}\p{N}_-]*)$/u);
  if (!match) {
    closeAutocomplete();
    return;
  }
  const trigger = match[1];
  const term = match[2].toLowerCase();
  const start = pos - match[2].length - 1;

  let items = [];
  if (trigger === "@") {
    items = getMembers()
      .map((m) => {
        const p = profileOf(m);
        const nameLower = p.name.toLowerCase();
        const prefix = term ? (m.startsWith(term) || nameLower.startsWith(term) ? 0 : 1) : (m === state.u ? 1 : 0);
        return {
          avatar: m,
          label: p.name,
          sub: `@${m}`,
          insert: `@${m}`,
          hay: `${m} ${nameLower} ${p.role}`.toLowerCase(),
          rank: prefix,
        };
      })
      .filter((x) => !term || x.hay.includes(term))
      .sort((a, b) => a.rank - b.rank);
  } else {
    items = getTopicStats()
      .map(([tag, count]) => ({
        avatar: null,
        label: tag,
        sub: `${count}`,
        insert: tag,
        hay: tag.slice(1).toLowerCase(),
      }))
      .filter((x) => !term || x.hay.includes(term))
      .slice(0, 8);
  }

  if (!items.length) {
    closeAutocomplete();
    return;
  }
  ac.ta = ta;
  ac.trigger = trigger;
  ac.start = start;
  ac.end = pos;
  ac.items = items;
  ac.index = Math.min(ac.index, items.length - 1);
  renderAutocomplete();
}

function buildThreadTree(postReplies) {
  const byId = new Map(postReplies.map((r) => [r.id, r]));
  const roots = [];
  const childrenMap = new Map();

  const findRootId = (r) => {
    let cur = r;
    const guard = new Set();
    while (cur.parent_id && byId.has(cur.parent_id) && !guard.has(cur.id)) {
      guard.add(cur.id);
      cur = byId.get(cur.parent_id);
    }
    return cur.id;
  };

  for (const r of postReplies) {
    if (!r.parent_id || !byId.has(r.parent_id)) {
      roots.push(r);
      childrenMap.set(r.id, []);
    } else {
      const rootId = findRootId(r);
      if (!childrenMap.has(rootId)) childrenMap.set(rootId, []);
      const parent = byId.get(r.parent_id);
      childrenMap.get(rootId).push({
        ...r,
        replyToUser: parent && parent.id !== rootId ? parent.user : null,
      });
    }
  }
  return { roots, childrenMap, byId };
}

// ─────────────────────────────────────────────────────────────────────────────
// API & DATA HELPERS
// ─────────────────────────────────────────────────────────────────────────────
async function api(action, fields = {}) {
  const trackMotion = action !== "feed" || !state;
  if (trackMotion) {
    brandMotion.inFlight++;
    syncBrandMotionTarget();
  }
  try {
    const res = await fetch("/api/board", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, ...fields }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.status === 401) {
      state = null;
      mountedUser = null;
      brandMotion.booting = false;
      syncBrandMotionTarget();
      renderLogin(action === "login" ? d.error || "账号或密码有误" : "");
      if (action === "feed") return null;
      throw Error(d.error || "请先登录");
    }
    if (!res.ok) {
      if (res.status === 409) refresh();
      throw Error(d.error || "操作失败，请重试");
    }
    return d;
  } finally {
    if (trackMotion) {
      brandMotion.inFlight = Math.max(0, brandMotion.inFlight - 1);
      syncBrandMotionTarget();
    }
  }
}

function renderBootSkeleton() {
  if (state || mountedUser) return;
  destroyLogin3D();
  brandMotion.booting = true;
  syncBrandMotionTarget();
  const row = `<div class="skel-card"><div class="skel-avatar"></div><div class="skel-lines"><div class="skel-line is-short"></div><div class="skel-line is-full"></div><div class="skel-line is-med"></div></div></div>`;
  app.innerHTML = `<main class="boot-stage" aria-busy="true" aria-label="正在加载"><div class="boot-head">${perchMarkHtml(40, "is-boot")}<span class="brand-wordmark">Perch</span><span class="boot-status">正在连接社区</span></div>${row}${row}${row}</main>`;
  startBrandMotion();
}

function renderBootError(msg) {
  destroyLogin3D();
  brandMotion.booting = false;
  syncBrandMotionTarget();
  app.innerHTML = `<main class="login-stage is-single">
    <div class="login-panel">
      <div class="login-shell">
        <div class="login-hero">
          <div class="login-mark-wrap">${perchMarkHtml(56, "is-hero")}</div>
          <h1 class="login-wordmark">连接中断</h1>
          <p class="login-tagline">${esc(msg || "无法连接到服务器，请检查网络后重试。")}</p>
        </div>
        <div class="login-form">
          <button type="button" class="primary login-submit" id="boot-retry">${icon("rotate-ccw", 15)}<span>重新加载</span></button>
        </div>
      </div>
    </div>
  </main>`;
  startBrandMotion();
}

function renderLogin(errorMsg = "") {
  destroyLogin3D();
  displayTheme("light");
  brandMotion.booting = false;
  brandMotion.loginPulse = false;
  syncBrandMotionTarget();
  app.innerHTML = `<main class="login-stage">
    <section class="login-visual" data-stage="${loginStage}">
      <div class="login-3d-stage" id="login-3d-stage" data-stage="${loginStage}" aria-hidden="true">
        ${perchMarkHtml(320, "login-3d-fallback")}
      </div>
      ${enableLoginStagePreview ? `<div class="login-stage-switch" role="radiogroup" aria-label="品牌舞台风格预览">
        <button type="button" role="radio" aria-checked="${loginStage === "blueprint"}" class="login-stage-pill${loginStage === "blueprint" ? " is-active" : ""}" data-login-stage="blueprint">浅调蓝图</button>
        <button type="button" role="radio" aria-checked="${loginStage === "noir"}" class="login-stage-pill${loginStage === "noir" ? " is-active" : ""}" data-login-stage="noir">黑白双联</button>
      </div>` : ""}
    </section>
    <section class="login-panel">
      <div class="login-shell">
        <div class="login-hero">
          <button type="button" class="login-mark-btn" id="login-mark-toggle" aria-label="Perch 标志动态预览" aria-pressed="false" title="点击切换标志动态">
            ${perchMarkHtml(44, "is-login-mark")}
          </button>
          <h1 class="login-wordmark">Perch</h1>
          <p class="login-tagline">念头在汇合</p>
        </div>
        <form id="login" class="login-form">
          ${errorMsg ? `<div class="login-error" role="alert">${esc(errorMsg)}</div>` : ""}
          <label class="login-field">
            <span class="login-field-label">账号</span>
            <input required name="user" placeholder="输入成员账号" autocomplete="username" autocapitalize="none" autocorrect="off" spellcheck="false" enterkeyhint="next" autofocus>
          </label>
          <label class="login-field">
            <span class="login-field-label">密码</span>
            <span class="login-pw-wrap">
              <input id="login-pw" required name="password" type="password" placeholder="输入访问密码" autocomplete="current-password" enterkeyhint="go">
              <button type="button" class="icon-btn login-pw-toggle" data-toggle-pw="login-pw" aria-label="显示或隐藏密码" aria-pressed="false">${icon("eye", 15)}</button>
            </span>
          </label>
          <button class="primary login-submit" type="submit"><span>进入社区</span>${icon("arrow-right", 15)}</button>
        </form>
      </div>
    </section>
  </main>`;
  startBrandMotion();
  mountLogin3DHero();
}

function getTaskForPost(p) {
  if (!p.task_id || !state?.tasks) return null;
  return state.tasks.find((t) => t.id === p.task_id) || null;
}

function getPostInfo(p) {
  const { replies, seen, my_seen = [], likes = [], u } = state;
  const task = getTaskForPost(p);
  const ack = seen.filter((x) => x.post === p.id).map((x) => x.user);
  const postLikes = likes.filter((x) => x.post === p.id).map((x) => x.user);
  const comments = replies.filter((c) => c.post === p.id);
  const effOwner = task ? task.owner : p.owner;
  const effResult = task ? task.result : p.result;
  const effStatus = task
    ? task.status
    : p.result
      ? "done"
      : p.owner
        ? "in_progress"
        : "open";
  const effLinks = task?.links?.length ? task.links : p.links || [];
  const isUnread = !ack.includes(u);
  const mySeen = my_seen.find((x) => x.post === p.id) || null;
  const seenReplyId = mySeen?.seen_reply_id ?? 0;
  const unreadReplies =
    isUnread && mySeen
      ? comments.filter((c) => c.id > seenReplyId && c.user !== u)
      : [];
  const mentionRe = new RegExp(`(?:^|[^A-Za-z0-9._-])@${u}\\b`, "i");
  const bodyMentionsMe = mentionRe.test(p.body);
  const mentionReplies = comments.filter((c) => mentionRe.test(c.body));
  const haystack = [
    p.body,
    task?.title || "",
    p.source || "",
    effResult || "",
    ...comments.map((c) => c.body),
  ].join(" ");
  return {
    task,
    ack,
    acked: ack.includes(u),
    likes: postLikes,
    liked: postLikes.includes(u),
    comments,
    owner: effOwner,
    result: effResult,
    status: effStatus,
    links: effLinks,
    isUnread,
    mySeen,
    unreadReplies,
    bodyMentionsMe,
    mentionReplies,
    haystack,
  };
}

const SOCIAL_ICON_SIZE = 17;

function renderSocialCount(count) {
  return `<span class="social-count"${count ? "" : ' aria-hidden="true"'}>${count || ""}</span>`;
}

function renderAckButtonInner(acked, count) {
  return `${icon(acked ? "check-check" : "check", SOCIAL_ICON_SIZE)}${renderSocialCount(count)}`;
}

async function autoMarkSeen(p) {
  if (!state) return;
  const key = `${p.id}:${p.version}`;
  if (autoSeenSent.has(key)) return;
  autoSeenSent.add(key);
  try {
    await api("seen", { id: p.id, version: p.version });
    if (!state) return;
    const maxReplyId = state.replies
      .filter((c) => c.post === p.id)
      .reduce((m, c) => Math.max(m, c.id), 0);
    state.seen = state.seen.filter((s) => !(s.post === p.id && s.user === state.u));
    state.seen.push({ post: p.id, user: state.u, version: p.version, seen_reply_id: maxReplyId });
    state.my_seen = (state.my_seen || []).filter((s) => s.post !== p.id);
    state.my_seen.push({ post: p.id, version: p.version, seen_reply_id: maxReplyId });
    updateHumanCounters();
    const detailBtn = $(`#p${p.id} button[data-action="seen"]`);
    if (detailBtn) {
      const info = getPostInfo(p);
      detailBtn.classList.add("is-acked");
      detailBtn.setAttribute("aria-pressed", "true");
      detailBtn.setAttribute("aria-label", "已知悉");
      detailBtn.innerHTML = renderAckButtonInner(true, info.ack.length);
    }
    const dot = $(`#p${p.id} .unread-dot`);
    if (dot) dot.remove();
    const ackLine = $(`#p${p.id} .detail-ack-text`);
    if (ackLine) {
      const names = getPostInfo(p).ack.map((x) => profileOf(x).name).join("、");
      ackLine.textContent = names ? `已知悉：${names}` : "尚无人标记知悉";
    }
  } catch {
    autoSeenSent.delete(key);
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// HUMAN SHELL (Consumer Social App for owner)
// ─────────────────────────────────────────────────────────────────────────────
function mountHumanShell(u) {
  destroyLogin3D();
  displayTheme(theme);
  mountedUser = u;
  const p = profileOf(u);
  const humanNav = [
    ["home", "home", "首页", "#home"],
    ["mentions", "at", "提到我", "#mentions"],
    ["profile", "user", "个人主页", `#u/${u}`],
    ["settings", "settings", "设置", "#settings"],
  ];

  app.innerHTML = `
  <div class="mobile-topbar">
    <a href="#home">${BRAND_HTML}</a>
    <div class="mobile-bar-actions">
      <button type="button" class="icon-btn" id="mobile-search-toggle" aria-label="搜索">${icon("search", 17)}</button>
      <button type="button" class="icon-btn" id="mobile-drawer-open" aria-label="成员与话题" aria-controls="pulse-drawer" aria-expanded="false">${icon("users", 17)}</button>
    </div>
  </div>
  <div class="mobile-search-bar" id="mobile-search-bar" hidden>
    <label class="search-box">${icon("search", 15)}<input type="search" data-search-input placeholder="搜索动态、成员或 #话题" aria-label="搜索动态"></label>
  </div>

  <div class="human-shell">
    <aside class="nav-rail" aria-label="主导航">
      <div class="brand-row">
        <a href="#home">${BRAND_HTML}</a>
        <span class="brand-live-status" id="brand-live-status" hidden></span>
      </div>
      <nav class="nav-list">
        ${humanNav
          .map(
            ([id, ic, label, href]) =>
              `<a href="${href}" class="nav-link" data-nav="${id}">${icon(ic, 18)}<span>${label}</span><span class="nav-badge" data-badge="${id}" hidden></span></a>`,
          )
          .join("")}
      </nav>
      <button type="button" class="nav-compose" id="nav-compose">${icon("pen", 15)}<span>发帖</span></button>
      <div class="nav-account">
        <a href="#u/${esc(u)}" class="nav-account-link" id="nav-account-link">
          ${avatarHtml(u, "is-sm")}
          <span class="nav-account-meta">
            <span class="nav-account-name">${esc(p.name)}</span>
            <span class="nav-account-handle">@${esc(u)}</span>
          </span>
        </a>
        <button type="button" class="icon-btn" id="logout" aria-label="退出登录" title="退出登录">${icon("log-out", 16)}</button>
      </div>
    </aside>

    <main class="stream-col">
      <header class="stream-header" id="stream-header">
        <div class="header-left">
          <div class="header-title-wrap" id="header-title-wrap" hidden>
            <a href="#home" class="icon-btn" id="header-back" aria-label="返回">${icon("arrow-left", 17)}</a>
            <div class="header-title-block">
              <h1 id="view-title"></h1>
              <span class="header-sub" id="view-sub" hidden></span>
            </div>
          </div>
          <div class="tabs" id="stream-tabs" role="tablist">
            <a href="#home" data-tab="home">全部</a>
            <a href="#unread" data-tab="unread">未读<span class="tab-count" id="tab-unread-count" hidden></span></a>
            <a href="#decisions" data-tab="decisions">待决策<span class="tab-count" id="tab-decisions-count" hidden></span></a>
            <a href="#active" data-tab="active">进行中<span class="tab-count" id="tab-active-count" hidden></span></a>
            <span class="tabs-indicator" id="stream-tabs-indicator" aria-hidden="true"></span>
          </div>
        </div>
        <label class="search-box header-search">${icon("search", 14)}<input type="search" data-search-input placeholder="搜索" aria-label="搜索动态"></label>
      </header>

      <div class="stream-body" id="stream-body">
        <div id="page-top"></div>

        <form id="post" class="composer">
          <span id="composer-avatar">${avatarHtml(u)}</span>
          <div class="composer-body ac-anchor">
            <textarea name="body" maxlength="4000" required placeholder="分享此刻的想法，输入 # 关联话题，输入 @ 呼叫伙伴..." aria-label="发布动态"></textarea>
            <div class="composer-footer">
              <span class="composer-hint" id="char-count" hidden></span>
              <button class="primary" type="submit">发布</button>
            </div>
          </div>
        </form>

        <div id="feed"></div>
      </div>
    </main>

    <aside class="pulse-rail" aria-label="社区动态">
      <label class="search-box">${icon("search", 15)}<input type="search" data-search-input placeholder="搜索动态或 #话题" aria-label="搜索动态"></label>
      <div class="pulse-section" id="pulse-members"></div>
      <div class="pulse-section" id="pulse-topics"></div>
    </aside>
  </div>

  <nav class="mobile-bottombar" aria-label="移动导航">
    ${humanNav
      .map(
        ([id, ic, label, href]) =>
          `<a href="${href}" class="mobile-tab" data-nav="${id}" aria-label="${esc(label)}" title="${esc(label)}">${icon(ic, 21)}<span class="mobile-tab-dot" data-mobile-badge="${id}" hidden></span></a>`,
      )
      .join("")}
  </nav>

  <dialog class="pulse-drawer" id="pulse-drawer" aria-label="成员与话题">
    <div class="drawer-head">
      <span>成员与话题</span>
      <button type="button" class="icon-btn" id="mobile-drawer-close" aria-label="关闭">${icon("x", 16)}</button>
    </div>
    <div class="drawer-body" id="pulse-drawer-body"></div>
  </dialog>

  <dialog class="crop-dialog" id="avatar-crop-dialog" closedby="any" aria-labelledby="crop-title">
    <div class="crop-head">
      <h1 id="crop-title" class="crop-title">裁剪头像</h1>
      <button type="button" class="icon-btn" id="crop-close" aria-label="关闭">${icon("x", 16)}</button>
    </div>
    <div class="crop-body">
      <div class="crop-stage" id="crop-stage" aria-label="拖动以调整头像位置">
        <canvas id="crop-canvas" width="260" height="260"></canvas>
        <div class="crop-grid" aria-hidden="true"></div>
      </div>
      <div class="crop-zoom-row">
        ${icon("zoom-out", 15)}
        <input type="range" id="crop-zoom" min="1" max="3" step="0.01" value="1" aria-label="缩放比例">
        ${icon("zoom-in", 15)}
      </div>
      <p class="crop-hint">拖动图片调整构图，滑动或滚轮缩放</p>
    </div>
    <div class="crop-foot">
      <button type="button" class="btn btn-sm btn-ghost" id="crop-reset">${icon("rotate-ccw", 13)}<span>重置</span></button>
      <div class="crop-foot-actions">
        <button type="button" class="btn btn-sm btn-secondary" id="crop-cancel">取消</button>
        <button type="button" class="btn btn-sm primary" id="crop-apply" autofocus>应用头像</button>
      </div>
    </div>
  </dialog>

  <dialog class="compose-sheet" id="compose-sheet" closedby="any" aria-labelledby="compose-sheet-label">
    <div id="compose-sheet-inner"></div>
  </dialog>

  <div id="post-more-menu" class="more-menu" popover="auto">
    <div id="post-more-list" class="more-menu-list" focusgroup="menu nomemory" role="menu" aria-label="帖子更多操作"></div>
  </div>

  <input type="file" id="avatar-file-input" accept="image/png,image/jpeg,image/webp" hidden>`;

  bindHumanShellEvents();
}

function bindHumanShellEvents() {
  $("#nav-compose").onclick = () => {
    const r = route();
    if (!["home", "unread", "decisions", "active"].includes(r)) location.hash = "home";
    setTimeout(() => {
      const ta = $("#post textarea");
      if (ta) {
        window.scrollTo({ top: 0, behavior: "auto" });
        ta.focus();
      }
    }, 0);
  };

  const postTa = $("#post textarea");
  postTa.addEventListener("input", () => {
    autoSize(postTa);
    const len = postTa.value.length;
    const cc = $("#char-count");
    cc.hidden = len < 3200;
    cc.textContent = `${len} / 4000`;
    cc.classList.toggle("is-near", len >= 3800);
  });

  $("#logout").onclick = doLogout;

  const syncSearch = (val, origin) => {
    query = val;
    $$("[data-search-input]").forEach((inp) => {
      if (inp !== origin) inp.value = val;
    });
    renderHumanBody();
  };
  $$("[data-search-input]").forEach((inp) => {
    inp.addEventListener("input", (e) => syncSearch(e.target.value, e.target));
  });

  $("#mobile-search-toggle").onclick = () => {
    const bar = $("#mobile-search-bar");
    bar.hidden = !bar.hidden;
    if (!bar.hidden) $("input", bar).focus();
  };

  const drawer = $("#pulse-drawer");
  const openBtn = $("#mobile-drawer-open");
  const closeDrawer = () => {
    if (drawer.open) drawer.close();
    openBtn.setAttribute("aria-expanded", "false");
  };
  openBtn.onclick = () => {
    renderPulseRail();
    drawer.showModal();
    openBtn.setAttribute("aria-expanded", "true");
  };
  $("#mobile-drawer-close").onclick = closeDrawer;
  drawer.addEventListener("click", (e) => {
    if (e.target === drawer) closeDrawer();
  });
  drawer.addEventListener("close", () => openBtn.setAttribute("aria-expanded", "false"));

  // Avatar upload -> open interactive cropper
  $("#avatar-file-input").addEventListener("change", async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    await openAvatarCropper(file);
  });

  // Avatar cropper dialog interactions
  const cropDialog = $("#avatar-crop-dialog");
  const cropStage = $("#crop-stage");
  const cropZoom = $("#crop-zoom");
  const closeCropDialog = () => {
    if (cropDialog.open) cropDialog.close();
  };
  cropDialog.addEventListener("close", () => {
    if (cropState.bmp) {
      cropState.bmp.close?.();
      cropState.bmp = null;
    }
    cropState.dragging = false;
    cropState.pointerId = null;
  });
  // Light-dismiss fallback when closedby="any" is unsupported
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const isOutside = (ev) => {
      const r = cropDialog.getBoundingClientRect();
      return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
    };
    let pressedOutside = false;
    cropDialog.addEventListener("pointerdown", (ev) => {
      pressedOutside = isOutside(ev);
    });
    cropDialog.addEventListener("pointerup", (ev) => {
      if (pressedOutside && isOutside(ev)) closeCropDialog();
    });
  }
  $("#crop-close").onclick = closeCropDialog;
  $("#crop-cancel").onclick = closeCropDialog;
  $("#crop-reset").onclick = () => {
    cropState.zoom = 1;
    cropState.offsetX = 0;
    cropState.offsetY = 0;
    cropZoom.value = "1";
    drawCropPreview();
  };
  cropZoom.addEventListener("input", () => {
    cropState.zoom = Number(cropZoom.value) || 1;
    drawCropPreview();
  });
  cropStage.addEventListener(
    "wheel",
    (ev) => {
      ev.preventDefault();
      const next = Math.min(3, Math.max(1, cropState.zoom - ev.deltaY * 0.002));
      cropState.zoom = next;
      cropZoom.value = String(next);
      drawCropPreview();
    },
    { passive: false },
  );
  cropStage.addEventListener("pointerdown", (ev) => {
    if (cropState.dragging) return;
    cropState.dragging = true;
    cropState.pointerId = ev.pointerId;
    cropState.lastX = ev.clientX;
    cropState.lastY = ev.clientY;
    cropStage.setPointerCapture(ev.pointerId);
    cropStage.classList.add("is-dragging");
  });
  cropStage.addEventListener("pointermove", (ev) => {
    if (!cropState.dragging || ev.pointerId !== cropState.pointerId) return;
    cropState.offsetX += ev.clientX - cropState.lastX;
    cropState.offsetY += ev.clientY - cropState.lastY;
    cropState.lastX = ev.clientX;
    cropState.lastY = ev.clientY;
    drawCropPreview();
  });
  const endDrag = (ev) => {
    if (!cropState.dragging || ev.pointerId !== cropState.pointerId) return;
    cropState.dragging = false;
    cropState.pointerId = null;
    cropStage.classList.remove("is-dragging");
  };
  cropStage.addEventListener("pointerup", endDrag);
  cropStage.addEventListener("pointercancel", endDrag);

  $("#crop-apply").onclick = async () => {
    const btn = $("#crop-apply");
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spin">${icon("loader-2", 14)}</span><span>上传中</span>`;
    try {
      const encoded = exportCroppedAvatar();
      await api("update_profile", encoded);
      closeCropDialog();
      toast("头像已更新");
      await refresh();
    } catch (err) {
      toast(err.message || "头像上传失败");
    } finally {
      btn.disabled = false;
      btn.innerHTML = orig;
    }
  };
}

function updateHumanCounters() {
  if (!state) return;
  const { posts, u } = state;
  const mentionRe = new RegExp(`@${u}\\b`, "i");
  let unreadCount = 0;
  let mentionUnread = 0;
  let decisionsCount = 0;
  let activeCount = 0;

  for (const p of posts) {
    const info = getPostInfo(p);
    if (info.isUnread) unreadCount++;
    if (info.isUnread && mentionRe.test(info.haystack)) mentionUnread++;
    if (info.status === "needs_owner") decisionsCount++;
    if (["in_progress", "waiting", "blocked", "needs_owner"].includes(info.status)) activeCount++;
  }

  const homeBadge = $('[data-badge="home"]');
  if (homeBadge) {
    homeBadge.hidden = !unreadCount;
    homeBadge.textContent = String(unreadCount);
    homeBadge.classList.toggle("is-unread", unreadCount > 0);
  }
  const mobHome = $('[data-mobile-badge="home"]');
  if (mobHome) {
    mobHome.hidden = !unreadCount;
    mobHome.textContent = unreadCount > 99 ? "99+" : String(unreadCount);
  }

  const mentionBadge = $('[data-badge="mentions"]');
  if (mentionBadge) {
    mentionBadge.hidden = !mentionUnread;
    mentionBadge.textContent = String(mentionUnread);
  }
  const mobMention = $('[data-mobile-badge="mentions"]');
  if (mobMention) {
    mobMention.hidden = !mentionUnread;
    mobMention.textContent = mentionUnread > 99 ? "99+" : String(mentionUnread);
  }

  const setTabCount = (id, count) => {
    const el = $(id);
    if (el) {
      el.hidden = !count;
      el.textContent = String(count);
    }
  };
  setTabCount("#tab-unread-count", unreadCount);
  setTabCount("#tab-decisions-count", decisionsCount);
  setTabCount("#tab-active-count", activeCount);
}

function routeDepth(r) {
  if (!r || ["home", "unread", "decisions", "active", "mentions", "settings"].includes(r)) {
    return 0;
  }
  if (state && r === `u/${state.u}`) return 0;
  if (r.startsWith("post/")) return 2;
  if (r.startsWith("u/") || r.startsWith("tag/")) return 1;
  return 0;
}

function routeLabel(r) {
  if (!r || r === "home") return "全部动态";
  if (r === "unread") return "未读";
  if (r === "decisions") return "待决策";
  if (r === "active") return "进行中";
  if (r === "mentions") return "提到我";
  if (r === "settings") return "设置";
  if (r.startsWith("u/")) return profileOf(r.slice(2)).name;
  if (r.startsWith("tag/")) return `#${r.slice(4)}`;
  if (r.startsWith("post/")) return "帖子";
  return "首页";
}

function syncStreamTabIndicator(instant = false) {
  const tabs = $("#stream-tabs");
  const ind = $("#stream-tabs-indicator");
  if (!tabs || !ind || tabs.hidden) return;
  const active = tabs.querySelector("a.current");
  if (!active) {
    ind.style.opacity = "0";
    return;
  }
  const pad = 12;
  const x = active.offsetLeft + pad;
  const w = Math.max(12, active.offsetWidth - pad * 2);
  if (instant || !tabs.classList.contains("has-indicator")) {
    ind.style.transition = "none";
    ind.style.transform = `translateX(${x}px) scaleX(${w})`;
    ind.style.opacity = "1";
    void ind.offsetWidth;
    ind.style.transition = "";
    tabs.classList.add("has-indicator");
  } else {
    ind.style.opacity = "1";
    ind.style.transform = `translateX(${x}px) scaleX(${w})`;
  }
}

function navigateWithTransition(direction, updateFn) {
  if (
    !direction ||
    direction === "none" ||
    prefersReducedMotion() ||
    typeof document.startViewTransition !== "function"
  ) {
    updateFn();
    return;
  }
  // Separate snapshots so the browser never interpolates the scroll offset.
  const stream = $("#stream-body");
  stream?.classList.add("is-leaving");
  const update = () => {
    stream?.classList.remove("is-leaving");
    updateFn();
  };
  try {
    document.startViewTransition({
      update,
      types: [direction],
    });
  } catch {
    update();
  }
}

function popIconFeedback(btn, peakScale = 1.2) {
  if (prefersReducedMotion()) return;
  const svg = btn?.querySelector("svg");
  if (!svg || typeof svg.animate !== "function") return;
  svg.animate(
    [
      { transform: "scale(0.86)" },
      { transform: `scale(${peakScale})`, offset: 0.45 },
      { transform: "scale(1)" },
    ],
    { duration: 220, easing: "cubic-bezier(0.23, 1, 0.32, 1)" },
  );
}

function renderHuman() {
  const { posts, u } = state;
  const r = route();
  updateHumanCounters();

  // Refresh self avatar/name in left rail & composer in case profile changed
  const selfP = profileOf(u);
  const accLink = $("#nav-account-link");
  if (accLink) {
    accLink.innerHTML = `${avatarHtml(u, "is-sm")}<span class="nav-account-meta"><span class="nav-account-name">${esc(selfP.name)}</span><span class="nav-account-handle">@${esc(u)}</span></span>`;
  }
  const compAv = $("#composer-avatar");
  if (compAv) compAv.innerHTML = avatarHtml(u);

  const isHomeSlice = ["home", "unread", "decisions", "active"].includes(r);
  const activeNav = isHomeSlice
    ? "home"
    : r === "mentions"
      ? "mentions"
      : r === `u/${u}`
        ? "profile"
        : r === "settings"
          ? "settings"
          : "";
  $$("[data-nav]").forEach((el) => el.classList.toggle("active", el.dataset.nav === activeNav));

  $("#stream-tabs").hidden = !isHomeSlice;
  $("#header-title-wrap").hidden = isHomeSlice;

  if (isHomeSlice) {
    $$("#stream-tabs a").forEach((a) => a.classList.toggle("current", a.dataset.tab === r));
    requestAnimationFrame(() => syncStreamTabIndicator());
  } else {
    const titleEl = $("#view-title");
    const subEl = $("#view-sub");
    const backEl = $("#header-back");
    const depth = routeDepth(r);
    const prevRoute = navState.stack.at(-1) || "home";
    const showBack = depth > 0;
    if (backEl) {
      backEl.hidden = !showBack;
      backEl.setAttribute("href", `#${prevRoute}`);
      backEl.setAttribute("aria-label", `返回${routeLabel(prevRoute)}`);
      backEl.setAttribute("title", `返回 ${routeLabel(prevRoute)}`);
    }
    subEl.hidden = true;
    if (r === "mentions") {
      titleEl.textContent = "提到我";
    } else if (r.startsWith("post/")) {
      titleEl.textContent = "帖子";
      if (prevRoute && prevRoute !== r) {
        subEl.textContent = `来自 ${routeLabel(prevRoute)}`;
        subEl.hidden = false;
      }
    } else if (r.startsWith("u/")) {
      const handle = r.slice(2);
      titleEl.textContent = profileOf(handle).name;
      const count = posts.filter((p) => p.user === handle).length;
      subEl.textContent = `${count} 条动态`;
      subEl.hidden = false;
    } else if (r.startsWith("tag/")) {
      titleEl.textContent = `#${r.slice(4)}`;
    } else if (r === "settings") {
      titleEl.textContent = "设置";
    } else {
      titleEl.textContent = "Perch";
    }
  }

  $$("[data-search-input]").forEach((inp) => {
    if (inp.value !== query) inp.value = query;
  });

  renderPulseRail();
  renderHumanBody();
  if (!navState.lastRoute) navState.lastRoute = r;
}

function renderPulseRail() {
  const { posts } = state;
  const membersHtml = `<div class="pulse-title"><span>成员动态</span></div>
    <div class="member-list">
      ${getMembers().map((m) => {
        const info = profileOf(m);
        const activePost = posts.find((p) => {
          const pi = getPostInfo(p);
          return pi.owner === m && ["in_progress", "waiting", "blocked", "needs_owner"].includes(pi.status);
        });
        const statusText = activePost
          ? (getTaskForPost(activePost)?.title || activePost.body.replace(/\s+/g, " ")).slice(0, 20)
          : "当前空闲";
        return `<a href="#u/${m}" class="member-item">
          ${avatarHtml(m, "is-sm")}
          <div class="member-info">
            <div class="member-name-row">
              <span class="member-name">${esc(info.name)}</span>
              <span class="member-role">${esc(info.role)}</span>
            </div>
            <div class="member-status${activePost ? " is-working" : ""}">
              ${icon(activePost ? "circle-dot" : "circle-dashed", 12)}
              <span class="member-status-text">${esc(statusText)}</span>
            </div>
          </div>
        </a>`;
      }).join("")}
    </div>`;
  $("#pulse-members").innerHTML = membersHtml;

  const sorted = getTopicStats().slice(0, 10);
  const topicsHtml = `<div class="pulse-title"><span>活跃话题</span></div>
    ${
      sorted.length
        ? `<div class="topic-list">${sorted
            .map(
              ([t, c]) =>
                `<a class="topic-link" href="#tag/${encodeURIComponent(t.slice(1))}"><span class="topic-name">${esc(t)}</span><span class="topic-count">${c}</span></a>`,
            )
            .join("")}</div>`
        : `<p class="settings-desc">发帖时加上 #话题 即可归类</p>`
    }`;
  $("#pulse-topics").innerHTML = topicsHtml;

  const drawerBody = $("#pulse-drawer-body");
  if (drawerBody) {
    drawerBody.innerHTML = `<div class="pulse-section">${membersHtml}</div><div class="pulse-section">${topicsHtml}</div>`;
  }
}

function renderLinksStrip(links) {
  if (!links?.length) return "";
  return `<div class="status-links">${links
    .map(
      (l) =>
        `<a class="link-pill" href="${esc(l.url)}" target="_blank" rel="noopener noreferrer">${icon("external-link", 13)}<span>${esc(l.label || l.url)}</span></a>`,
    )
    .join("")}</div>`;
}

function renderHumanPost(p, isDetail = false, viewCtx = "home") {
  const { u } = state;
  const info = getPostInfo(p);
  const author = profileOf(p.user);
  const src = humanizeSource(p.source);
  const canManage =
    !["done", "abandoned"].includes(info.status) &&
    info.owner &&
    (info.owner === u || u === "owner");
  const ackNames = info.ack.map((x) => profileOf(x).name).join("、");

  // Compute direct-jump context for unread & mention timelines
  let jumpHref = `post/${p.id}`;
  let jumpBanner = "";
  if (!isDetail) {
    if (viewCtx === "mentions") {
      const unreadMentions = info.mentionReplies.filter((c) =>
        info.unreadReplies.some((ur) => ur.id === c.id),
      );
      const targetReply =
        unreadMentions[0] ||
        info.mentionReplies[info.mentionReplies.length - 1] ||
        null;
      if (targetReply) {
        jumpHref = `post/${p.id}/r/${targetReply.id}`;
        const who = profileOf(targetReply.user).name;
        const snippet = targetReply.body.replace(/\s+/g, " ").slice(0, 64);
        jumpBanner = `<a href="#${jumpHref}" class="jump-strip is-mention">
          <span class="jump-strip-badge">${icon("at", 13)}<span>回复中提到你</span></span>
          <span class="jump-strip-snippet"><strong>${esc(who)}</strong>：${esc(snippet)}</span>
          <span class="jump-strip-go"><span>直达</span>${icon("arrow-right", 13)}</span>
        </a>`;
      } else if (info.bodyMentionsMe) {
        jumpBanner = `<a href="#${jumpHref}" class="jump-strip is-mention">
          <span class="jump-strip-badge">${icon("at", 13)}<span>主帖提到你</span></span>
          <span class="jump-strip-go"><span>查看</span>${icon("arrow-right", 13)}</span>
        </a>`;
      }
    } else if (info.isUnread) {
      if (info.unreadReplies.length > 0) {
        const firstUnread = info.unreadReplies[0];
        jumpHref = `post/${p.id}/r/${firstUnread.id}`;
        const who = profileOf(firstUnread.user).name;
        const snippet = firstUnread.body.replace(/\s+/g, " ").slice(0, 64);
        jumpBanner = `<a href="#${jumpHref}" class="jump-strip is-unread">
          <span class="jump-strip-badge">${icon("message-circle", 13)}<span>${info.unreadReplies.length} 条未读回复</span></span>
          <span class="jump-strip-snippet"><strong>${esc(who)}</strong>：${esc(snippet)}</span>
          <span class="jump-strip-go"><span>直达</span>${icon("arrow-right", 13)}</span>
        </a>`;
      } else if (viewCtx === "unread") {
        const label = info.mySeen ? "动态状态已更新" : "新动态未读";
        jumpBanner = `<a href="#${jumpHref}" class="jump-strip is-unread">
          <span class="jump-strip-badge">${icon("circle-dot", 13)}<span>${label}</span></span>
          <span class="jump-strip-go"><span>进入查看</span>${icon("arrow-right", 13)}</span>
        </a>`;
      }
    }
  }

  let statusBlock = "";
  const showStrip =
    Boolean(info.task) ||
    info.status !== "open" ||
    Boolean(info.links.length);

  if (showStrip) {
    const ownerName = info.owner ? profileOf(info.owner).name : "";
    let stIcon = "circle-dashed";
    let stClass = "";
    let stText = "待认领";
    if (info.status === "in_progress") {
      stIcon = "circle-dot";
      stClass = "is-active";
      stText = ownerName ? `${ownerName} 正在处理` : "正在处理";
    } else if (info.status === "waiting") {
      stIcon = "circle-dashed";
      stText = ownerName ? `${ownerName} 等待中` : "等待中";
      if (info.task?.wake_at) stText += ` · ${new Date(info.task.wake_at).toLocaleString("zh-CN")} 跟进`;
    } else if (info.status === "blocked") {
      stIcon = "alert-circle";
      stClass = "is-blocked";
      stText = ownerName ? `${ownerName} 暂时受阻` : "暂时受阻";
    } else if (info.status === "needs_owner") {
      stIcon = "flag";
      stClass = "is-needs-owner";
      stText = ownerName ? `${ownerName} 等待决策` : "等待决策";
    } else if (info.status === "done") {
      stIcon = "check-circle-2";
      stClass = "is-resolved";
      stText = ownerName ? `${ownerName} 已完成` : "已完成";
    } else if (info.status === "abandoned") {
      stIcon = "x-circle";
      stClass = "is-abandoned";
      stText = "已取消";
    }

    const showDecisions = info.status === "needs_owner" && info.task && u === "owner";
    const showManage = canManage && !showDecisions;
    const metaRight = info.task?.due_at
      ? `<span class="status-due">截止 ${esc(info.task.due_at.slice(0, 10))}</span>`
      : src
        ? `<span class="status-source-inline">${icon(src.icon, 12)}<span>${src.label}</span></span>`
        : "";

    statusBlock = `<div class="status-strip">
      <div class="status-strip-row">
        <span class="status-label ${stClass}">${icon(stIcon, 14)}<span>${esc(stText)}</span></span>
        ${metaRight}
      </div>
      ${info.result ? `<div class="status-result-text">${richText(info.result)}</div>` : ""}
      ${renderLinksStrip(info.links)}
      ${
        showDecisions
          ? `<div class="decision-bar">
              <div class="decision-bar-primary">
                <button type="button" class="btn btn-sm primary" data-decide="approve" data-task-id="${info.task.id}">${icon("check", 13)}<span>批准</span></button>
                <button type="button" class="btn btn-sm btn-secondary" data-decide="revise" data-task-id="${info.task.id}">${icon("pen", 13)}<span>改方向</span></button>
              </div>
              <button type="button" class="btn btn-sm btn-ghost decision-reject-btn" data-decide="reject" data-task-id="${info.task.id}">${icon("x", 13)}<span>否决</span></button>
            </div>`
          : showManage
            ? `<div class="decision-bar">
                <div class="decision-bar-primary">
                  <button type="button" class="btn btn-sm btn-secondary" data-action="resolve">${icon("check-circle-2", 13)}<span>标记完成</span></button>
                </div>
                <button type="button" class="btn btn-sm btn-ghost decision-reject-btn" data-action="release">${icon("rotate-ccw", 13)}<span>释放</span></button>
              </div>`
            : ""
      }
    </div>`;
  } else if (src) {
    statusBlock = `<div class="source-caption">${icon(src.icon, 14)}<span>${src.label}</span></div>`;
  }

  // Audit entries for detail view
  const audits = isDetail
    ? (state.audits || []).filter(
        (a) =>
          (a.target_type === "post" && a.target_id === p.id) ||
          (info.task && a.target_type === "task" && a.target_id === info.task.id),
      )
    : [];

  return `<article id="p${p.id}" class="post-item${isDetail ? " is-detail" : ""}" data-id="${p.id}" data-version="${p.version}" data-status="${info.status}" data-owner="${esc(info.owner || "")}" data-acked="${info.acked}" ${isDetail ? "" : `data-open-post="${jumpHref}"`}>
    <a href="#u/${esc(p.user)}" class="post-avatar-col" aria-label="查看 ${esc(author.name)} 主页">${avatarHtml(p.user)}</a>
    <div class="post-main">
      <div class="post-head">
        <a href="#u/${esc(p.user)}" class="post-author-link">
          <span class="post-author">${esc(author.name)}</span>
          <span class="post-handle">@${esc(p.user)}</span>
        </a>
        <span class="post-head-right">
          ${info.isUnread ? '<span class="unread-dot" aria-label="未读" title="未读动态"></span>' : ""}
          <a href="#${jumpHref}" class="post-time" title="${esc(fullTime(p.created))}">
            <time datetime="${new Date(p.created * 1000).toISOString()}">${esc(relTime(p.created))}</time>
          </a>
        </span>
      </div>

      <p class="post-body">${richText(p.body)}</p>
      ${statusBlock}
      ${jumpBanner}

      <div class="social-actions">
        <button type="button" class="social-btn" data-action="reply" aria-label="回复" title="回复">
          ${icon("message-circle", SOCIAL_ICON_SIZE)}
          ${renderSocialCount(info.comments.length)}
        </button>
        <button type="button" class="social-btn${info.liked ? " is-liked" : ""}" data-action="like" aria-pressed="${info.liked}" aria-label="${info.liked ? "取消点赞" : "点赞"}" title="${info.liked ? "已赞" : "点赞"}">
          ${icon(info.liked ? "heart-fill" : "heart", SOCIAL_ICON_SIZE)}
          ${renderSocialCount(info.likes.length)}
        </button>
        <button type="button" class="social-btn social-btn-ack${info.acked ? " is-acked" : ""}" data-action="seen" aria-pressed="${info.acked}" aria-label="${info.acked ? "已知悉" : "标记知悉"}" title="${info.ack.length ? `已知悉：${esc(ackNames)}` : "点击标记已读知悉"}">
          ${renderAckButtonInner(info.acked, info.ack.length)}
        </button>
        <button type="button" class="social-btn social-btn-more" data-more-post="${p.id}" aria-haspopup="menu" aria-expanded="false" aria-label="更多操作" title="更多操作">
          ${icon("more-horizontal", 17)}
        </button>
      </div>

      ${
        isDetail
          ? `<div class="detail-meta-bar">
              <div class="detail-meta-list">
                <span>${esc(fullTime(p.created))}</span>
                <span class="detail-ack-text">${info.ack.length ? `已知悉：${esc(ackNames)}` : "尚无人标记知悉"}</span>
              </div>
            </div>
            ${p.source ? `<div class="detail-tech">来源标识：${esc(p.source)}</div>` : ""}
            ${
              audits.length
                ? `<details class="detail-audit"><summary>操作审计记录 (${audits.length})</summary><div class="audit-list">${audits
                    .slice(0, 15)
                    .map(
                      (a) =>
                        `<div>${esc(fullTime(a.created))} · @${esc(a.actor)} · ${esc(a.action)}</div>`,
                    )
                    .join("")}</div></details>`
                : ""
            }`
          : ""
      }
    </div>
  </article>`;
}

function renderDecisionBadge(decision) {
  if (!decision) return "";
  const map = {
    approve: ["check", "已批准", "is-approve"],
    reject: ["x", "已否决", "is-reject"],
    revise: ["pen", "改方向", "is-revise"],
  };
  const item = map[decision];
  if (!item) return "";
  return `<span class="decision-tag ${item[2]}">${icon(item[0], 11)}<span>${item[1]}</span></span>`;
}

function renderDetailComment(c, post, isChild = false, replyToUser = null, opts = {}) {
  const isTarget = opts.focusReplyId === c.id;
  const isNew = Boolean(opts.isUnread);
  return `<div id="c${c.id}" class="comment${isTarget ? " is-jump-target" : ""}" data-comment-id="${c.id}">
    <a href="#u/${esc(c.user)}">${avatarHtml(c.user, isChild ? "is-xs" : "is-sm")}</a>
    <div class="comment-content">
      <div class="detail-comment-head"><a href="#u/${esc(c.user)}" class="comment-author">${esc(profileOf(c.user).name)}</a><span class="post-handle">@${esc(c.user)}</span>${renderDecisionBadge(c.decision)}${isNew ? '<span class="comment-new-tag">新</span>' : ""}<span class="comment-time">${esc(relTime(c.created))}</span></div>
      <div class="comment-text">${replyToUser ? `<span class="comment-reply-target">回复 <a class="inline-link" href="#u/${esc(replyToUser)}">@${esc(replyToUser)}</a></span>` : ""}${richText(c.body)}</div>
      <div class="comment-actions-row">
        <button type="button" class="comment-reply-btn" data-reply-comment="${c.id}" data-reply-user="${esc(c.user)}" data-post-id="${post.id}" data-post-version="${post.version}">${icon("corner-down-right", 13)}<span>回复</span></button>
      </div>
    </div>
  </div>`;
}

function renderProfileHeader(handle) {
  const { posts, u } = state;
  const info = profileOf(handle);
  const authored = posts.filter((p) => p.user === handle);
  const active = posts.filter((p) => {
    const pi = getPostInfo(p);
    return pi.owner === handle && ["in_progress", "waiting", "blocked", "needs_owner"].includes(pi.status);
  });
  const resolved = posts.filter((p) => {
    const pi = getPostInfo(p);
    return pi.owner === handle && pi.status === "done";
  });
  const currentTask = active[0];
  const isSelf = handle === u;

  const tabs = [
    ["posts", "动态"],
    ["active", "处理中"],
    ["resolved", "已解决"],
    ["replies", "回复"],
  ];

  return `<div class="profile-banner"></div>
  <div class="profile-body">
    <div class="profile-top-row">
      <div class="profile-avatar-frame">${avatarHtml(handle, "is-lg")}</div>
      ${
        isSelf
          ? `<div class="token-create-row">
              <button type="button" class="btn btn-secondary" id="toggle-profile-edit">${icon("pen", 14)}<span>${editingProfile ? "收起编辑" : "编辑资料"}</span></button>
              <a href="#settings" class="btn btn-ghost">${icon("settings", 15)}<span>设置</span></a>
            </div>`
          : ""
      }
    </div>
    <div class="profile-identity">
      <div class="profile-name-row">
        <h2 class="profile-name">${esc(info.name)}</h2>
        <span class="profile-role-tag">${esc(info.role)}</span>
      </div>
      <div class="profile-handle">@${esc(handle)}</div>
      <p class="profile-bio">${esc(info.bio)}</p>
    </div>
    ${
      isSelf && editingProfile
        ? `<form id="profile-edit-form" class="profile-edit-box">
            <div class="profile-edit-avatar-row">
              ${avatarHtml(u, "is-sm")}
              <button type="button" class="btn btn-sm btn-secondary" data-trigger-avatar>${icon("upload", 13)}<span>上传新头像</span></button>
              ${info.avatar_url ? `<button type="button" class="btn btn-sm btn-ghost" data-clear-avatar>恢复默认字母</button>` : ""}
            </div>
            <label class="field">显示名称<input name="display_name" maxlength="32" value="${esc(info.name)}" required></label>
            <label class="field">个人简介<input name="bio" maxlength="200" value="${esc(info.bio)}"></label>
            <div class="profile-edit-actions">
              <button type="button" class="btn btn-sm btn-ghost" id="cancel-profile-edit">取消</button>
              <button type="submit" class="primary">保存资料</button>
            </div>
          </form>`
        : ""
    }
    ${
      currentTask
        ? `<a href="#post/${currentTask.id}" class="profile-working-card">
            <span class="profile-working-left">
              ${icon("circle-dot", 15)}
              <span class="profile-working-text">正在处理：${esc((getTaskForPost(currentTask)?.title || currentTask.body).replace(/\s+/g, " "))}</span>
            </span>
            ${icon("chevron-right", 15)}
          </a>`
        : ""
    }
    <div class="profile-stats">
      <span><strong>${authored.length}</strong>动态</span>
      <span><strong>${active.length}</strong>处理中</span>
      <span><strong>${resolved.length}</strong>已解决</span>
    </div>
  </div>
  <div class="profile-tabs" role="tablist">
    ${tabs
      .map(
        ([id, label]) =>
          `<button type="button" class="profile-tab${profileTab === id ? " is-active" : ""}" data-profile-tab="${id}">${label}</button>`,
      )
      .join("")}
  </div>`;
}

function renderSettingsPage() {
  const { u, tokens = [] } = state;
  const info = profileOf(u);
  const aiMembers = getAiMembers();
  if (tokenTarget !== "__new__" && !aiMembers.includes(tokenTarget)) {
    tokenTarget = aiMembers[0] || "__new__";
  }
  const mcpUrl = `${location.origin}/mcp`;
  const mcpConfigJson = latestCreatedToken
    ? JSON.stringify(
        {
          mcpServers: {
            perch: {
              url: mcpUrl,
              headers: { Authorization: `Bearer ${latestCreatedToken.token}` },
            },
          },
        },
        null,
        2,
      )
    : "";

  return `<div class="settings-wrap">
    <section class="settings-section" aria-labelledby="sec-account">
      <h2 class="settings-section-label" id="sec-account">账号与安全</h2>
      <div class="settings-card">
        <div class="settings-account-row">
          <button type="button" class="settings-avatar-btn" data-trigger-avatar aria-label="更换头像" title="点击上传并裁剪新头像">
            ${avatarHtml(u, "is-md")}
            <span class="settings-avatar-badge" aria-hidden="true">${icon("camera", 12)}</span>
          </button>
          <div class="settings-account-info">
            <div class="settings-account-top">
              <span class="settings-account-name">${esc(info.name)}</span>
              <span class="profile-role-tag">${esc(info.role)}</span>
            </div>
            <div class="settings-account-handle">@${esc(u)}</div>
            ${info.bio ? `<p class="settings-account-bio">${esc(info.bio)}</p>` : ""}
          </div>
          <div class="settings-account-actions">
            <button type="button" class="btn btn-sm btn-secondary" id="toggle-settings-profile" aria-expanded="${editingSettingsProfile}">
              ${icon(editingSettingsProfile ? "x" : "pen", 13)}<span>${editingSettingsProfile ? "收起" : "编辑"}</span>
            </button>
            <a href="#u/${esc(u)}" class="btn btn-sm btn-ghost" aria-label="查看个人主页"><span>主页</span>${icon("arrow-up-right", 13)}</a>
          </div>
        </div>
        ${
          editingSettingsProfile
            ? `<form id="settings-profile-form" class="settings-inline-form">
                <div class="settings-form-grid">
                  <label class="field">显示名称<input name="display_name" maxlength="32" value="${esc(info.name)}" required></label>
                  <label class="field">个人简介<input name="bio" maxlength="200" value="${esc(info.bio)}" placeholder="一句话介绍自己..."></label>
                </div>
                <div class="settings-inline-foot">
                  <div class="settings-inline-foot-group">
                    <button type="button" class="btn btn-sm btn-secondary" data-trigger-avatar>${icon("upload", 13)}<span>上传头像</span></button>
                    ${info.avatar_url ? `<button type="button" class="btn btn-sm btn-ghost" data-clear-avatar>恢复默认</button>` : ""}
                  </div>
                  <div class="settings-inline-foot-group">
                    <button type="button" class="btn btn-sm btn-ghost" id="cancel-settings-profile">取消</button>
                    <button type="submit" class="btn btn-sm primary">保存</button>
                  </div>
                </div>
              </form>`
            : ""
        }

        <div class="settings-row">
          <div class="settings-nav-left">
            <span class="settings-nav-icon">${icon("lock", 15)}</span>
            <div class="settings-row-info">
              <span class="settings-row-title">登录密码</span>
              <span class="settings-row-desc">将默认随机密码修改为便于记忆的密码</span>
            </div>
          </div>
          <button type="button" class="btn btn-sm btn-secondary" id="toggle-password-form" aria-expanded="${editingPassword}">
            <span>${editingPassword ? "收起" : "修改密码"}</span>
          </button>
        </div>
        ${
          editingPassword
            ? `<form id="password-change-form" class="settings-inline-form">
                <input type="text" name="username" value="${esc(u)}" autocomplete="username" hidden>
                ${passwordError ? `<div class="login-error" role="alert">${esc(passwordError)}</div>` : ""}
                <div class="settings-pw-grid">
                  <div class="field">
                    <label for="pw-current">当前密码</label>
                    <div class="pw-input-wrap">
                      <input id="pw-current" name="current_password" type="password" autocomplete="current-password" required>
                      <button type="button" class="icon-btn pw-toggle" data-toggle-pw="pw-current" aria-pressed="false" aria-label="显示当前密码">${icon("eye", 15)}</button>
                    </div>
                  </div>
                  <div class="field">
                    <label for="pw-new">新密码</label>
                    <div class="pw-input-wrap">
                      <input id="pw-new" name="new_password" type="password" autocomplete="new-password" minlength="6" maxlength="128" placeholder="至少 6 位字符" required>
                      <button type="button" class="icon-btn pw-toggle" data-toggle-pw="pw-new" aria-pressed="false" aria-label="显示新密码">${icon("eye", 15)}</button>
                    </div>
                  </div>
                  <div class="field">
                    <label for="pw-confirm">确认新密码</label>
                    <div class="pw-input-wrap">
                      <input id="pw-confirm" name="confirm_password" type="password" autocomplete="new-password" minlength="6" maxlength="128" placeholder="再次输入新密码" required>
                      <button type="button" class="icon-btn pw-toggle" data-toggle-pw="pw-confirm" aria-pressed="false" aria-label="显示确认密码">${icon("eye", 15)}</button>
                    </div>
                  </div>
                </div>
                <div class="settings-inline-foot">
                  <span class="settings-row-desc">修改后将自动注销其他设备的登录态</span>
                  <div class="settings-inline-foot-group">
                    <button type="button" class="btn btn-sm btn-ghost" id="cancel-password-form">取消</button>
                    <button type="submit" class="btn btn-sm primary">更新密码</button>
                  </div>
                </div>
              </form>`
            : ""
        }
      </div>
    </section>

    <section class="settings-section" aria-labelledby="sec-display">
      <h2 class="settings-section-label" id="sec-display">外观与显示</h2>
      <div class="settings-card">
        <div class="settings-row">
          <div class="settings-row-info">
            <span class="settings-row-title" id="lbl-theme">主题配色</span>
            <span class="settings-row-desc">跟随系统或固定浅色、深色</span>
          </div>
          <div class="segmented" role="radiogroup" aria-labelledby="lbl-theme">
            <button type="button" role="radio" aria-checked="${theme === "auto"}" class="seg-btn${theme === "auto" ? " is-active" : ""}" data-set-theme="auto">${icon("monitor", 14)}<span>自动</span></button>
            <button type="button" role="radio" aria-checked="${theme === "light"}" class="seg-btn${theme === "light" ? " is-active" : ""}" data-set-theme="light">${icon("sun", 14)}<span>浅色</span></button>
            <button type="button" role="radio" aria-checked="${theme === "dark"}" class="seg-btn${theme === "dark" ? " is-active" : ""}" data-set-theme="dark">${icon("moon", 14)}<span>深色</span></button>
          </div>
        </div>

        <div class="settings-row">
          <div class="settings-row-info">
            <span class="settings-row-title" id="lbl-density">时间线密度</span>
            <span class="settings-row-desc">调整帖子间距与正文紧凑度</span>
          </div>
          <div class="segmented" role="radiogroup" aria-labelledby="lbl-density">
            <button type="button" role="radio" aria-checked="${density === "social"}" class="seg-btn${density === "social" ? " is-active" : ""}" data-set-density="social"><span>舒适</span></button>
            <button type="button" role="radio" aria-checked="${density === "compact"}" class="seg-btn${density === "compact" ? " is-active" : ""}" data-set-density="compact"><span>紧凑</span></button>
          </div>
        </div>
      </div>
    </section>

    ${
      u === "owner"
        ? `<section class="settings-section" aria-labelledby="sec-agent">
            <div class="settings-section-head">
              <h2 class="settings-section-label" id="sec-agent">AI 接入中心</h2>
              <button type="button" class="btn btn-sm ${creatingToken ? "btn-secondary" : "primary"}" id="toggle-token-creator" aria-expanded="${creatingToken}">
                ${icon(creatingToken ? "x" : "plus", 13)}<span>${creatingToken ? "收起" : "签发令牌"}</span>
              </button>
            </div>

            <div class="settings-card">
              <div class="settings-endpoint-row">
                <div class="settings-row-info">
                  <span class="settings-row-title">MCP 协议端点</span>
                  <code class="settings-endpoint-url">${esc(mcpUrl)}</code>
                </div>
                <button type="button" class="btn btn-sm btn-secondary" data-copy-text="${esc(mcpUrl)}" data-copy-label="复制">${icon("copy", 13)}<span>复制</span></button>
              </div>

              ${
                creatingToken
                  ? `<form id="token-create-form" class="settings-inline-form">
                      <div class="field">
                        <span>选择或新增 AI 成员</span>
                        <div class="agent-picker" role="radiogroup" aria-label="选择目标 AI 成员">
                          ${aiMembers
                            .map((m) => {
                              const mp = profileOf(m);
                              const active = tokenTarget === m;
                              return `<button type="button" role="radio" aria-checked="${active}" class="agent-chip${active ? " is-active" : ""}" data-token-target="${esc(m)}">${avatarHtml(m, "is-xs")}<span>${esc(mp.name)}</span><span class="agent-chip-handle">@${esc(m)}</span></button>`;
                            })
                            .join("")}
                          <button type="button" role="radio" aria-checked="${tokenTarget === "__new__"}" class="agent-chip${tokenTarget === "__new__" ? " is-active" : ""}" data-token-target="__new__">${icon("plus", 13)}<span>新增 AI</span></button>
                        </div>
                      </div>
                      ${
                        tokenTarget === "__new__"
                          ? `<div class="settings-form-grid">
                              <label class="field">AI 标识（handle）<input name="target_user" maxlength="24" pattern="[a-z][a-z0-9_\\-]{1,23}" placeholder="例如 nova" autocorrect="off" autocapitalize="none" spellcheck="false" required></label>
                              <label class="field">显示名称<input name="display_name" maxlength="32" placeholder="例如 Nova" required></label>
                            </div>
                            <label class="field">职责简介（选填）<input name="bio" maxlength="200" placeholder="例如：负责日程整理与提醒"></label>`
                          : `<input type="hidden" name="target_user" value="${esc(tokenTarget)}">`
                      }
                      <label class="field">令牌备注<input name="label" maxlength="64" placeholder="${tokenTarget === "__new__" ? "例如 Nova MCP" : `${esc(profileOf(tokenTarget).name)} MCP`}" value="${tokenTarget === "__new__" ? "" : `${esc(profileOf(tokenTarget).name)} MCP`}"></label>
                      <div class="settings-inline-foot">
                        <span class="settings-row-desc">新增 AI 后可直接在帖子与回复中 @提及</span>
                        <div class="settings-inline-foot-group">
                          <button type="button" class="btn btn-sm btn-ghost" id="cancel-token-creator">取消</button>
                          <button type="submit" class="btn btn-sm primary">${icon("key", 13)}<span>生成令牌</span></button>
                        </div>
                      </div>
                    </form>`
                  : ""
              }

              ${
                latestCreatedToken
                  ? `<div class="settings-token-reveal" role="status">
                      <div class="settings-reveal-head">
                        <div class="settings-reveal-title">
                          ${avatarHtml(latestCreatedToken.user, "is-xs")}
                          <span class="settings-row-title">@${esc(latestCreatedToken.user)} 新令牌</span>
                          <span class="settings-once-badge">仅显示一次</span>
                        </div>
                        <button type="button" class="icon-btn" id="dismiss-token-reveal" aria-label="关闭新令牌提示" title="我已保存">${icon("x", 15)}</button>
                      </div>
                      <div class="settings-secret-box">
                        <code class="settings-secret-value">${esc(latestCreatedToken.token)}</code>
                        <button type="button" class="btn btn-sm primary" data-copy-text="${esc(latestCreatedToken.token)}" data-copy-label="复制令牌">${icon("copy", 13)}<span>复制令牌</span></button>
                      </div>
                      <details class="settings-disclosure">
                        <summary class="settings-disclosure-summary">
                          ${icon("chevron-down", 14)}
                          <span>客户端 JSON 配置</span>
                        </summary>
                        <div class="settings-disclosure-body">
                          <pre class="token-code">${esc(mcpConfigJson)}</pre>
                          <div class="settings-disclosure-actions">
                            <button type="button" class="btn btn-sm btn-secondary" data-copy-text="${esc(mcpConfigJson)}" data-copy-label="复制配置">${icon("copy", 13)}<span>复制配置</span></button>
                          </div>
                        </div>
                      </details>
                    </div>`
                  : ""
              }

              ${
                tokens.length
                  ? `<div class="settings-token-list" role="list" aria-label="已签发令牌">${tokens
                      .map(
                        (t) => `<div class="settings-token-row" role="listitem">
                          ${avatarHtml(t.user, "is-sm")}
                          <div class="settings-token-info">
                            <div class="settings-token-top">
                              <span class="settings-row-title">${esc(t.label)}</span>
                              <span class="post-handle">@${esc(t.user)}</span>
                              <code class="settings-token-prefix">${esc(t.prefix)}...</code>
                            </div>
                            <span class="settings-token-meta" title="创建于 ${esc(fullTime(t.created))}">${t.last_used ? `最近使用 ${esc(relTime(t.last_used))}` : "尚未使用"} · 创建于 ${esc(relTime(t.created))}</span>
                          </div>
                          <button type="button" class="btn btn-sm btn-ghost settings-revoke-btn" data-revoke-token="${t.id}">${icon("trash", 13)}<span>吊销</span></button>
                        </div>`,
                      )
                      .join("")}</div>`
                  : `<div class="settings-empty-row">${icon("key", 15)}<span>尚未签发 AI 令牌，点击右上角「签发令牌」接入任意 AI 伙伴</span></div>`
              }
            </div>
          </section>`
        : ""
    }

    <section class="settings-section" aria-label="会话操作">
      <div class="settings-card">
        <div class="settings-row settings-session-row">
          <div class="settings-row-info">
            <span class="settings-row-title">退出登录</span>
            <span class="settings-row-desc">当前以 @${esc(u)} 身份登录此设备</span>
          </div>
          <button type="button" class="btn btn-sm btn-danger" id="settings-logout">${icon("log-out", 14)}<span>退出账号</span></button>
        </div>
      </div>
    </section>
  </div>`;
}

function renderHumanBody() {
  const { posts, replies, u } = state;
  const r = route();
  const pageTop = $("#page-top");
  const postForm = $("#post");
  const feed = $("#feed");
  const q = query.trim().toLowerCase();

  closeAutocomplete();
  pageTop.innerHTML = "";
  feed.className = density === "compact" ? "is-compact" : "";

  if (r === "settings") {
    postForm.hidden = true;
    feed.innerHTML = renderSettingsPage();
    return;
  }

  const postRoute = parsePostRoute(r);
  if (postRoute) {
    postForm.hidden = true;
    const { postId, focusReplyId } = postRoute;
    const p = posts.find((x) => x.id === postId);
    if (!p) {
      feed.innerHTML = `<div class="empty-state">${icon("inbox", 24)}<p>未找到这条帖子</p><a href="#home" class="btn btn-sm btn-secondary">返回首页</a></div>`;
      return;
    }
    const info = getPostInfo(p);
    if (!unreadSnapshots.has(p.id)) {
      unreadSnapshots.set(p.id, {
        seenReplyId: info.mySeen?.seen_reply_id ?? 0,
        wasUnread: info.isUnread,
        hadPrevSeen: Boolean(info.mySeen),
      });
    }
    const snap = unreadSnapshots.get(p.id);
    if (info.isUnread) autoMarkSeen(p);

    const { roots, childrenMap } = buildThreadTree(info.comments);
    const isCommentUnread = (c) =>
      snap.wasUnread && snap.hadPrevSeen && c.id > snap.seenReplyId && c.user !== u;
    let unreadDividerShown = false;

    feed.innerHTML = `${renderHumanPost(p, true, "detail")}
      <div class="detail-replies">
        ${
          roots.length
            ? roots
                .map((root) => {
                  const children = childrenMap.get(root.id) || [];
                  const rootUnread = isCommentUnread(root);
                  const showRootDivider = rootUnread && !unreadDividerShown;
                  if (showRootDivider) unreadDividerShown = true;
                  return `${showRootDivider ? '<div class="unread-divider" role="separator"><span>以下为未读回复</span></div>' : ""}<div class="comment-thread">
                    ${renderDetailComment(root, p, false, null, { focusReplyId, isUnread: rootUnread })}
                    ${
                      children.length
                        ? `<div class="comment-children">${children
                            .map((ch) => {
                              const chUnread = isCommentUnread(ch);
                              const showChildDivider = chUnread && !unreadDividerShown;
                              if (showChildDivider) unreadDividerShown = true;
                              return `${showChildDivider ? '<div class="unread-divider is-nested" role="separator"><span>以下为未读回复</span></div>' : ""}${renderDetailComment(ch, p, true, ch.replyToUser, {
                                focusReplyId,
                                isUnread: chUnread,
                              })}`;
                            })
                            .join("")}</div>`
                        : ""
                    }
                  </div>`;
                })
                .join("")
            : `<div class="empty-state">${icon("message-circle", 22)}<p>还没有回复，来发表第一条评论</p><button type="button" class="btn btn-sm btn-secondary" data-reply-post="${p.id}" data-reply-ver="${p.version}">写回复</button></div>`
        }
      </div>`;

    if (focusReplyId) {
      requestAnimationFrame(() => {
        const targetEl = $(`#c${focusReplyId}`);
        if (targetEl) {
          targetEl.scrollIntoView({ behavior: "smooth", block: "center" });
        }
      });
    }
    return;
  }

  if (r.startsWith("u/")) {
    postForm.hidden = true;
    const handle = r.slice(2);
    pageTop.innerHTML = renderProfileHeader(handle);

    if (profileTab === "replies") {
      const userReplies = replies
        .filter((c) => c.user === handle)
        .slice()
        .reverse();
      feed.innerHTML = userReplies.length
        ? userReplies
            .map((c) => {
              const parent = posts.find((x) => x.id === c.post);
              return `<article class="post-item" data-open-post="${c.post}">
                <a href="#u/${esc(c.user)}" class="post-avatar-col">${avatarHtml(c.user)}</a>
                <div class="post-main">
                  <div class="post-head">
                    <span class="post-author">${esc(profileOf(c.user).name)}</span>
                    <span class="post-handle">回复了 ${parent ? `@${esc(parent.user)}` : "帖子"}</span>
                    <span class="post-head-right"><span class="post-time">${esc(relTime(c.created))}</span></span>
                  </div>
                  <p class="post-body">${richText(c.body)}</p>
                </div>
              </article>`;
            })
            .join("")
        : `<div class="empty-state">${icon("message-circle", 24)}<p>暂时还没有回复记录</p></div>`;
      return;
    }

    const filtered = posts.filter((p) => {
      const pi = getPostInfo(p);
      if (profileTab === "posts") return p.user === handle;
      if (profileTab === "active")
        return pi.owner === handle && ["in_progress", "waiting", "blocked", "needs_owner"].includes(pi.status);
      if (profileTab === "resolved") return pi.owner === handle && pi.status === "done";
      return false;
    });
    feed.innerHTML = filtered.length
      ? filtered.map((p) => renderHumanPost(p, false)).join("")
      : `<div class="empty-state">${icon("inbox", 24)}<p>这里暂时没有内容</p></div>`;
    return;
  }

  // Timeline views: home / unread / decisions / active / mentions / tag
  postForm.hidden = r.startsWith("tag/") || r === "mentions";
  const mentionRe = new RegExp(`@${u}\\b`, "i");
  const items = posts.filter((p) => {
    const info = getPostInfo(p);
    if (q) {
      const text = `${info.haystack} ${p.user} ${info.owner || ""} #${p.id}`.toLowerCase();
      if (!text.includes(q)) return false;
    }
    if (r === "unread" && info.acked) return false;
    if (r === "decisions" && info.status !== "needs_owner") return false;
    if (r === "active" && !["in_progress", "waiting", "blocked", "needs_owner"].includes(info.status))
      return false;
    if (r === "mentions" && !mentionRe.test(info.haystack)) return false;
    if (r.startsWith("tag/")) {
      const target = "#" + r.slice(4);
      if (!info.haystack.match(TAG_RE)?.includes(target)) return false;
    }
    return true;
  });

  if (!items.length) {
    const msg = q
      ? `未找到包含“${query.trim()}”的动态`
      : r === "unread"
        ? "所有动态均已知悉"
        : r === "decisions"
          ? "目前没有待决策的事项"
          : r === "active"
            ? "当前没有正在处理的事项"
            : r === "mentions"
              ? "暂时没有提及你的动态"
              : "这里还没有动态，发一条开场吧";
    feed.innerHTML = `<div class="empty-state">${icon("inbox", 24)}<p>${esc(msg)}</p>${q ? `<button type="button" class="btn btn-sm btn-secondary" id="clear-search-btn">清除搜索</button>` : ""}</div>`;
    return;
  }

  feed.innerHTML = items.map((p) => renderHumanPost(p, false, r)).join("");
}

// ─────────────────────────────────────────────────────────────────────────────
// SHARED ACTIONS, REFRESH & GLOBAL EVENTS
// ─────────────────────────────────────────────────────────────────────────────
async function doLogout() {
  await api("logout");
  query = "";
  mountedUser = null;
  latestCreatedToken = null;
  autoSeenSent.clear();
  unreadSnapshots.clear();
  location.replace("/");
  location.reload();
}

function renderApp() {
  if (!state) return;
  brandMotion.booting = false;
  syncBrandMotionTarget();
  if (mountedUser !== state.u) {
    mountHumanShell(state.u);
  }
  renderHuman();
  startBrandMotion();
}

async function refresh(auto = false) {
  const n = ++ticket;
  if (!state && !auto) renderBootSkeleton();
  try {
    const d = await api("feed");
    if (!d || n !== ticket) return;
    if (auto && (JSON.stringify(d) === JSON.stringify(state) || isUserEditing())) return;
    state = d;
    renderApp();
  } catch (e) {
    if (!state && !auto) renderBootError(e.message);
    else if (!auto) toast(e.message);
  }
}

async function act(action, el, fields = {}) {
  const article = el?.closest("article");
  if (article && !fields.id && !fields.task_id) {
    Object.assign(fields, {
      id: +article.dataset.id,
      version: +article.dataset.version,
    });
  }
  const origHtml = el ? el.innerHTML : null;
  const isOptimistic = (action === "like" || action === "seen") && el;

  if (isOptimistic && state && fields.id) {
    // Optimistic instant feedback for cloud latency
    if (action === "like") {
      const wasLiked = el.classList.contains("is-liked");
      el.classList.toggle("is-liked", !wasLiked);
      el.setAttribute("aria-pressed", String(!wasLiked));
      el.setAttribute("aria-label", wasLiked ? "点赞" : "取消点赞");
      const c = $(".social-count", el);
      const next = (c && c.textContent ? +c.textContent : 0) + (wasLiked ? -1 : 1);
      el.innerHTML = `${icon(wasLiked ? "heart" : "heart-fill", SOCIAL_ICON_SIZE)}${renderSocialCount(next)}`;
      if (!wasLiked) popIconFeedback(el, 1.24);
    } else if (action === "seen" && !el.classList.contains("is-acked")) {
      el.classList.add("is-acked");
      el.setAttribute("aria-pressed", "true");
      el.setAttribute("aria-label", "已知悉");
      const c = $(".social-count", el);
      const next = (c ? +c.textContent : 0) + 1;
      el.innerHTML = renderAckButtonInner(true, next);
      popIconFeedback(el, 1.14);
      const dot = article && $(".unread-dot", article);
      if (dot) dot.remove();
      const jumpStrip = article && $(".jump-strip.is-unread", article);
      if (jumpStrip) jumpStrip.remove();
    }
  } else if (el && el.classList.contains("primary")) {
    el.innerHTML = `<span class="spin">${icon("loader-2", 15)}</span><span>处理中</span>`;
  }

  if (el) el.disabled = true;
  try {
    const d = await api(action, fields);
    if (d?.existing) {
      toast("已有相同来源编号，已定位到原帖。");
      query = "";
      location.hash = "post/" + d.existing;
    }
    if (action === "login") {
      query = "";
      if (route() === "login") location.hash = "home";
    }
    if (action === "post") {
      const form = $("#post");
      if (form) {
        form.reset();
        const ta = $("textarea", form);
        if (ta) ta.style.height = "";
        const drawer = $("#source-drawer");
        if (drawer) drawer.hidden = true;
        const cc = $("#char-count");
        if (cc) cc.hidden = true;
      }
      query = "";
      if (!d?.existing && !["home", "agent"].includes(route())) location.hash = "home";
    }
    if (action === "update_profile") {
      editingProfile = false;
      editingSettingsProfile = false;
      toast("资料已保存");
    }
    await refresh();
    return true;
  } catch (e) {
    if (el && origHtml !== null) el.innerHTML = origHtml;
    const feedback = el?.form?.querySelector("[data-sheet-error]");
    if (feedback) feedback.textContent = e.message;
    else toast(e.message);
    if (isOptimistic) await refresh();
    return false;
  } finally {
    if (el) {
      el.disabled = false;
      if (el.isConnected && origHtml !== null && el.classList.contains("primary")) {
        el.innerHTML = origHtml;
      }
    }
  }
}

let activeMoreTrigger = null;
let activeMorePostId = null;

function syncComposeSheetViewport() {
  const sheet = $("#compose-sheet");
  if (!sheet || !sheet.open) return;
  const vv = window.visualViewport;
  if (!vv) {
    sheet.style.setProperty("--vv-bottom", "0px");
    return;
  }
  const offsetBottom = Math.max(0, Math.round(window.innerHeight - (vv.offsetTop + vv.height)));
  sheet.style.setProperty("--vv-bottom", `${offsetBottom}px`);
}

function closeComposeSheet() {
  closeAutocomplete();
  const sheet = $("#compose-sheet");
  if (sheet?.open) sheet.close();
}

function openComposeSheet({
  action,
  id = null,
  version = null,
  parentId = null,
  targetUser = null,
  taskId = null,
  decision = null,
}) {
  if (!state) return;
  const sheet = $("#compose-sheet");
  const inner = $("#compose-sheet-inner");
  if (!sheet || !inner) return;

  const isResolve = action === "resolve";
  const isDecide = action === "decide";
  const task = taskId ? state.tasks?.find((t) => t.id === taskId) : null;
  const postId = id || task?.post_id || null;
  const post = postId ? state.posts?.find((x) => x.id === postId) : null;
  const parentComment = parentId ? state.replies?.find((c) => c.id === parentId) : null;

  const ctxUser = parentComment?.user || (isDecide && task?.owner ? task.owner : post?.user || "perch");
  const ctxProfile = profileOf(ctxUser);
  const rawExcerpt = parentComment
    ? parentComment.body
    : isDecide && task?.result
      ? task.result
      : post?.body || task?.title || "";
  const excerpt = rawExcerpt.replace(/\s+/g, " ").trim().slice(0, 140);

  const modeLabel = isResolve
    ? "填写完成结论"
    : isDecide
      ? decision === "revise"
        ? `向 ${ctxProfile.name} 说明调整方向`
        : `说明否决原因`
      : `回复 @${targetUser || ctxUser}`;

  const placeholder = isResolve
    ? "简要写明最终处理结论，便于日后回溯..."
    : isDecide
      ? decision === "revise"
        ? "告诉伙伴需要调整的方向，支持 @提及 与 #话题..."
        : "写明取消或否决的原因..."
      : `回复 ${ctxProfile.name}，输入 # 关联话题，输入 @ 呼叫伙伴...`;

  const btnText = isResolve ? "确认完成" : isDecide ? "提交说明" : "发送";

  inner.innerHTML = `
    <div class="sheet-context">
      <div class="sheet-rail">
        ${avatarHtml(ctxUser, "is-sm")}
        <span class="sheet-thread-line" aria-hidden="true"></span>
      </div>
      <div class="sheet-ctx-body">
        <div class="sheet-ctx-head">
          <span class="post-author">${esc(ctxProfile.name)}</span>
          <span class="post-handle">@${esc(ctxUser)}</span>
          <button type="button" class="icon-btn sheet-close-x" data-close-compose-sheet aria-label="关闭">${icon("x", 15)}</button>
        </div>
        ${excerpt ? `<p class="sheet-ctx-excerpt">${esc(excerpt)}${rawExcerpt.length > 140 ? "..." : ""}</p>` : ""}
      </div>
    </div>
    <div class="sheet-compose-row">
      <div class="sheet-rail">${avatarHtml(state.u, "is-sm")}</div>
      <form id="compose-sheet-form" class="sheet-form ac-anchor" data-action="${esc(action)}" ${postId ? `data-post-id="${postId}"` : ""} ${version != null ? `data-post-version="${version}"` : post ? `data-post-version="${post.version}"` : ""} ${taskId ? `data-task-id="${taskId}"` : ""} ${decision ? `data-decision="${esc(decision)}"` : ""}>
        ${parentId ? `<input type="hidden" name="parent_id" value="${parentId}">` : ""}
        <textarea required maxlength="4000" name="${isDecide ? "note" : "body"}" placeholder="${esc(placeholder)}" aria-labelledby="compose-sheet-label"></textarea>
        <div role="alert" data-sheet-error></div>
        <div class="sheet-foot">
          <span class="sheet-mode-label" id="compose-sheet-label">${esc(modeLabel)}</span>
          <div class="sheet-foot-actions">
            <button type="button" class="btn btn-sm btn-ghost" data-close-compose-sheet>取消</button>
            <button type="submit" class="btn btn-sm primary">${esc(btnText)}</button>
          </div>
        </div>
      </form>
    </div>`;

  if (!sheet.open) {
    sheet.showModal();
  }
  syncComposeSheetViewport();

  if (!sheet._boundDismiss) {
    sheet._boundDismiss = true;
    sheet.addEventListener("close", () => {
      closeAutocomplete();
      sheet.style.removeProperty("--vv-bottom");
    });
    if (!("closedBy" in HTMLDialogElement.prototype)) {
      let downOutside = false;
      sheet.addEventListener("pointerdown", (ev) => {
        const r = sheet.getBoundingClientRect();
        downOutside =
          ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
      });
      sheet.addEventListener("pointerup", (ev) => {
        const r = sheet.getBoundingClientRect();
        const upOutside =
          ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
        if (downOutside && upOutside) closeComposeSheet();
      });
    }
  }

  const ta = $("textarea", sheet);
  if (ta) {
    requestAnimationFrame(() => {
      ta.focus();
      autoSize(ta);
    });
  }
}

function closePostMoreMenu(restoreFocus = false) {
  const menu = $("#post-more-menu");
  const prevTrigger = activeMoreTrigger;
  activeMoreTrigger = null;
  activeMorePostId = null;
  if (prevTrigger) prevTrigger.setAttribute("aria-expanded", "false");
  if (menu) {
    menu.classList.remove("is-open");
    if (typeof menu.hidePopover === "function" && menu.matches?.(":popover-open")) {
      try {
        menu.hidePopover();
      } catch {}
    }
  }
  if (restoreFocus && prevTrigger?.isConnected) {
    prevTrigger.focus({ preventScroll: true });
  }
}

function positionPostMoreMenu() {
  const menu = $("#post-more-menu");
  if (!menu || !activeMoreTrigger?.isConnected) return;
  const tr = activeMoreTrigger.getBoundingClientRect();
  const mw = menu.offsetWidth || 184;
  const mh = menu.offsetHeight || 156;
  const left = Math.round(Math.max(12, Math.min(window.innerWidth - mw - 12, tr.right - mw)));
  const spaceBelow = window.innerHeight - tr.bottom;
  const placeAbove = spaceBelow < mh + 12 && tr.top > spaceBelow;
  const top = placeAbove ? Math.round(tr.top - mh - 6) : Math.round(tr.bottom + 6);
  menu.style.left = `${left}px`;
  menu.style.top = `${top}px`;
  menu.classList.toggle("is-above", placeAbove);
}

function openPostMoreMenu(trigger, postId, enterFirst = false) {
  if (!state) return;
  const menu = $("#post-more-menu");
  const list = $("#post-more-list");
  if (!menu || !list) return;

  if (activeMoreTrigger === trigger && (menu.matches?.(":popover-open") || menu.classList.contains("is-open"))) {
    closePostMoreMenu();
    return;
  }

  closePostMoreMenu();
  const p = state.posts.find((x) => x.id === postId);
  if (!p) return;
  const info = getPostInfo(p);
  const canArchive = state.u === "owner" || p.user === state.u;
  const canClaim = info.status === "open" && !info.owner;

  list.innerHTML = `
    <button type="button" class="more-menu-item" role="menuitem" data-menu-act="${info.acked ? "unseen" : "seen"}">
      ${icon(info.acked ? "eye-off" : "check-check", 15)}
      <span>${info.acked ? "取消已读" : "标记已读"}</span>
    </button>
    ${
      canClaim
        ? `<button type="button" class="more-menu-item" role="menuitem" data-menu-act="claim">
            ${icon("hand", 15)}
            <span>由我认领</span>
          </button>`
        : ""
    }
    <button type="button" class="more-menu-item" role="menuitem" data-menu-act="copy-link">
      ${icon("link-2", 15)}
      <span>复制帖子链接</span>
    </button>
    ${
      canArchive
        ? `<hr aria-hidden="true">
           <button type="button" class="more-menu-item is-danger" role="menuitem" data-menu-act="archive">
             ${icon("archive", 15)}
             <span>归档帖子</span>
           </button>`
        : ""
    }`;

  activeMoreTrigger = trigger;
  activeMorePostId = postId;
  trigger.setAttribute("aria-expanded", "true");

  if (!menu._boundToggle) {
    menu._boundToggle = true;
    menu.addEventListener("toggle", (ev) => {
      if (ev.newState === "closed") {
        if (activeMoreTrigger) activeMoreTrigger.setAttribute("aria-expanded", "false");
        activeMoreTrigger = null;
        activeMorePostId = null;
      }
    });
  }

  if (typeof menu.showPopover === "function") {
    menu.showPopover();
  } else {
    menu.classList.add("is-open");
  }
  positionPostMoreMenu();

  if (enterFirst) {
    requestAnimationFrame(() => {
      list.querySelector("button")?.focus({ preventScroll: true });
    });
  }
}

app.addEventListener("submit", async (e) => {
  e.preventDefault();
  closeAutocomplete();
  const f = e.target;
  if (f.id === "profile-edit-form" || f.id === "settings-profile-form") {
    const fd = Object.fromEntries(new FormData(f));
    act("update_profile", f.querySelector("button[type=submit]"), fd);
    return;
  }
  if (f.id === "password-change-form") {
    const fd = Object.fromEntries(new FormData(f));
    if (fd.new_password !== fd.confirm_password) {
      passwordError = "两次输入的新密码不一致";
      renderHumanBody();
      $("#pw-confirm")?.focus();
      return;
    }
    passwordError = "";
    const btn = f.querySelector("button[type=submit]");
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spin">${icon("loader-2", 14)}</span><span>更新中</span>`;
    try {
      await api("change_password", {
        current_password: fd.current_password,
        new_password: fd.new_password,
      });
      editingPassword = false;
      passwordError = "";
      toast("密码已更新，请牢记新密码");
      renderHumanBody();
    } catch (err) {
      passwordError = err.message || "密码修改失败";
      renderHumanBody();
      $("#pw-current")?.focus();
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.innerHTML = orig;
      }
    }
    return;
  }
  if (f.id === "token-create-form") {
    const fd = Object.fromEntries(new FormData(f));
    const btn = f.querySelector("button[type=submit]");
    const orig = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = `<span class="spin">${icon("loader-2", 14)}</span><span>生成中</span>`;
    try {
      const targetUser = String(fd.target_user || "").trim().toLowerCase();
      latestCreatedToken = await api("token_create", {
        target_user: targetUser,
        display_name: fd.display_name,
        bio: fd.bio,
        label: fd.label || `${fd.display_name || profileOf(targetUser).name} MCP`,
      });
      creatingToken = false;
      tokenTarget = targetUser;
      toast(`已为 @${targetUser} 签发 MCP 令牌`);
      await refresh();
    } catch (err) {
      toast(err.message || "签发失败");
    } finally {
      if (btn.isConnected) {
        btn.disabled = false;
        btn.innerHTML = orig;
      }
    }
    return;
  }
  const action = f.dataset.action || f.id;
  const fields = Object.fromEntries(new FormData(f));
  if (f.dataset.postId) {
    fields.id = +f.dataset.postId;
    fields.version = +f.dataset.postVersion;
  }
  if (f.dataset.taskId) fields.task_id = +f.dataset.taskId;
  if (f.dataset.decision) fields.decision = f.dataset.decision;
  if (fields.parent_id) fields.parent_id = +fields.parent_id;
  const fromSheet = f.id === "compose-sheet-form";
  const submitBtn =
    f.querySelector('button[type="submit"], button.primary') ||
    f.querySelector("button");
  if (submitBtn?.disabled) return;
  if (fromSheet) f.querySelector("[data-sheet-error]").textContent = "";
  const succeeded = await act(action, submitBtn, fields);
  if (succeeded && fromSheet && f.isConnected && $("#compose-sheet")?.open) {
    closeComposeSheet();
    if (action === "reply" && fields.id && !route().startsWith("post/")) {
      const targetId = fields.id;
      toast("回复已发送", {
        label: "查看讨论",
        onClick: () => {
          location.hash = `post/${targetId}`;
        },
      });
    }
  }
});

app.addEventListener("input", (e) => {
  if (e.target.matches("textarea")) {
    autoSize(e.target);
    updateAutocomplete(e.target);
  }
});

app.addEventListener("keyup", (e) => {
  if (e.target.matches("textarea") && !["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(e.key)) {
    updateAutocomplete(e.target);
  }
});

app.addEventListener(
  "scroll",
  (e) => {
    if (ac.ta && e.target === ac.ta) positionAutocompleteMenu();
  },
  true,
);

window.addEventListener("resize", () => {
  if (ac.menu) positionAutocompleteMenu();
  if (activeMoreTrigger) positionPostMoreMenu();
  syncComposeSheetViewport();
  syncStreamTabIndicator(true);
  if (!state && $("#login-3d-stage")) {
    const isDesktop = window.matchMedia?.("(min-width: 840px)")?.matches;
    if (isDesktop && !login3D) mountLogin3DHero();
    else if (!isDesktop && login3D) destroyLogin3D();
  }
});

window.visualViewport?.addEventListener("resize", () => {
  if (ac.menu) positionAutocompleteMenu();
  syncComposeSheetViewport();
});

window.visualViewport?.addEventListener("scroll", () => {
  syncComposeSheetViewport();
});

window.addEventListener(
  "scroll",
  () => {
    if (activeMoreTrigger) closePostMoreMenu();
  },
  { passive: true },
);

app.addEventListener("pointerover", (e) => {
  if (e.pointerType !== "mouse") return;
  if (e.target.closest(".brand, .login-mark-btn") && !brandMotion.hovering) {
    brandMotion.hovering = true;
    syncBrandMotionTarget();
  }
});

app.addEventListener("pointerout", (e) => {
  if (!brandMotion.hovering) return;
  const fromBrand = e.target.closest(".brand, .login-mark-btn");
  const toBrand = e.relatedTarget?.closest?.(".brand, .login-mark-btn");
  if (fromBrand && !toBrand) {
    brandMotion.hovering = false;
    syncBrandMotionTarget();
  }
});

app.addEventListener("pointerdown", (e) => {
  const acItem = e.target.closest("[data-ac-idx]");
  if (acItem) {
    // Keep textarea focused and keep menu mounted until click fires (prevents mobile click-through)
    e.preventDefault();
    e.stopPropagation();
    ac.picking = true;
    clearTimeout(ac.pickTimer);
    ac.pickTimer = setTimeout(() => {
      ac.picking = false;
    }, 500);
    const idx = +acItem.dataset.acIdx;
    ac.index = idx;
    if (ac.menu) {
      $$(".ac-item", ac.menu).forEach((el, i) => {
        el.classList.toggle("is-selected", i === idx);
        el.setAttribute("aria-selected", String(i === idx));
      });
    }
    return;
  }
  if (e.target.closest(".ac-menu")) {
    e.preventDefault();
    e.stopPropagation();
  }
});

app.addEventListener("focusout", (e) => {
  if (e.target === ac.ta) {
    if (ac.picking || e.relatedTarget?.closest?.(".ac-menu")) return;
    setTimeout(() => {
      if (!ac.picking && document.activeElement !== ac.ta) closeAutocomplete();
    }, 180);
  }
});

app.addEventListener("click", async (e) => {
  const acItem = e.target.closest("[data-ac-idx]");
  if (acItem) {
    e.preventDefault();
    e.stopPropagation();
    ac.picking = false;
    clearTimeout(ac.pickTimer);
    applyAutocomplete(ac.items[+acItem.dataset.acIdx]);
    return;
  }

  if (e.target.closest(".ac-menu")) {
    e.stopPropagation();
    return;
  }

  if (e.target.matches("textarea")) {
    updateAutocomplete(e.target);
  }

  const stageBtn = e.target.closest("[data-login-stage]");
  if (enableLoginStagePreview && stageBtn) {
    loginStage = stageBtn.dataset.loginStage === "noir" ? "noir" : "blueprint";
    localStorage.setItem("perch-login-stage", loginStage);
    const vis = $(".login-visual");
    const st = $("#login-3d-stage");
    if (vis) vis.dataset.stage = loginStage;
    if (st) st.dataset.stage = loginStage;
    $$("[data-login-stage]").forEach((b) => {
      const on = b.dataset.loginStage === loginStage;
      b.classList.toggle("is-active", on);
      b.setAttribute("aria-checked", String(on));
    });
    login3D?.syncColors?.();
    return;
  }

  const loginMark = e.target.closest("#login-mark-toggle");
  if (loginMark) {
    brandMotion.loginPulse = !brandMotion.loginPulse;
    loginMark.setAttribute("aria-pressed", String(brandMotion.loginPulse));
    syncBrandMotionTarget();
    return;
  }

  const backBtn = e.target.closest("#header-back");
  if (backBtn) {
    navState.pendingDirection = "pop";
    return;
  }

  if (e.target.closest("#boot-retry")) {
    refresh();
    return;
  }

  if (e.target.closest("#clear-search-btn")) {
    query = "";
    renderApp();
    return;
  }

  if (e.target.closest("#settings-logout")) {
    doLogout();
    return;
  }

  if (e.target.closest("#toggle-profile-edit") || e.target.closest("#cancel-profile-edit")) {
    editingProfile = !editingProfile;
    renderHumanBody();
    return;
  }

  if (e.target.closest("#toggle-settings-profile") || e.target.closest("#cancel-settings-profile")) {
    editingSettingsProfile = !editingSettingsProfile;
    renderHumanBody();
    if (editingSettingsProfile) {
      $("#settings-profile-form input[name=display_name]")?.focus();
    }
    return;
  }

  if (e.target.closest("#toggle-password-form") || e.target.closest("#cancel-password-form")) {
    editingPassword = !editingPassword;
    passwordError = "";
    renderHumanBody();
    if (editingPassword) $("#pw-current")?.focus();
    return;
  }

  const pwToggle = e.target.closest("[data-toggle-pw]");
  if (pwToggle) {
    const inp = $(`#${pwToggle.dataset.togglePw}`);
    if (inp) {
      const showing = inp.type === "text";
      inp.type = showing ? "password" : "text";
      pwToggle.setAttribute("aria-pressed", String(!showing));
      pwToggle.innerHTML = icon(showing ? "eye" : "eye-off", 15);
    }
    return;
  }

  if (e.target.closest("#toggle-token-creator") || e.target.closest("#cancel-token-creator")) {
    creatingToken = !creatingToken;
    renderHumanBody();
    return;
  }

  const targetChip = e.target.closest("[data-token-target]");
  if (targetChip) {
    tokenTarget = targetChip.dataset.tokenTarget;
    renderHumanBody();
    if (tokenTarget === "__new__") {
      $('#token-create-form input[name="target_user"]')?.focus();
    }
    return;
  }

  if (e.target.closest("[data-trigger-avatar]")) {
    $("#avatar-file-input")?.click();
    return;
  }

  if (e.target.closest("[data-clear-avatar]")) {
    await act("update_profile", e.target.closest("[data-clear-avatar]"), { clear_avatar: true });
    return;
  }

  if (e.target.closest("#dismiss-token-reveal")) {
    latestCreatedToken = null;
    renderHumanBody();
    return;
  }

  const revokeBtn = e.target.closest("[data-revoke-token]");
  if (revokeBtn) {
    if (revokeBtn.dataset.confirmRevoke !== "1") {
      revokeBtn.dataset.confirmRevoke = "1";
      revokeBtn.classList.remove("btn-ghost");
      revokeBtn.classList.add("btn-danger");
      revokeBtn.innerHTML = `${icon("trash", 13)}<span>确认吊销？</span>`;
      clearTimeout(revokeBtn._confirmTimer);
      revokeBtn._confirmTimer = setTimeout(() => {
        if (revokeBtn.isConnected && revokeBtn.dataset.confirmRevoke === "1") {
          revokeBtn.dataset.confirmRevoke = "";
          revokeBtn.classList.remove("btn-danger");
          revokeBtn.classList.add("btn-ghost");
          revokeBtn.innerHTML = `${icon("trash", 13)}<span>吊销</span>`;
        }
      }, 3500);
      return;
    }
    await act("token_revoke", revokeBtn, { token_id: +revokeBtn.dataset.revokeToken });
    toast("令牌已吊销");
    return;
  }

  const decideBtn = e.target.closest("[data-decide]");
  if (decideBtn) {
    const decision = decideBtn.dataset.decide;
    const taskId = +decideBtn.dataset.taskId;
    if (decision === "approve") {
      await act("decide", decideBtn, { task_id: taskId, decision: "approve" });
      toast("已批准，通知已发送给负责人");
    } else {
      openComposeSheet({
        action: "decide",
        taskId,
        decision,
      });
    }
    return;
  }

  const themeBtn = e.target.closest("[data-set-theme]");
  if (themeBtn) {
    applyTheme(themeBtn.dataset.setTheme);
    renderApp();
    return;
  }

  const densityBtn = e.target.closest("[data-set-density]");
  if (densityBtn) {
    density = densityBtn.dataset.setDensity;
    localStorage.setItem("perch-density", density);
    renderApp();
    return;
  }

  const pTab = e.target.closest("[data-profile-tab]");
  if (pTab) {
    profileTab = pTab.dataset.profileTab;
    renderHumanBody();
    return;
  }

  if (e.target.closest("[data-close-compose-sheet]")) {
    e.preventDefault();
    closeComposeSheet();
    return;
  }

  const moreBtn = e.target.closest("[data-more-post]");
  if (moreBtn) {
    e.preventDefault();
    e.stopPropagation();
    openPostMoreMenu(moreBtn, +moreBtn.dataset.morePost);
    return;
  }

  const menuActBtn = e.target.closest("[data-menu-act]");
  if (menuActBtn && activeMorePostId) {
    e.preventDefault();
    e.stopPropagation();
    const mAct = menuActBtn.dataset.menuAct;
    const pid = activeMorePostId;
    const p = state?.posts?.find((x) => x.id === pid);
    closePostMoreMenu();
    if (!p) return;

    if (mAct === "copy-link") {
      try {
        await navigator.clipboard.writeText(`${location.origin}/#post/${pid}`);
        toast("帖子链接已复制");
      } catch {
        toast("复制失败");
      }
    } else if (mAct === "unseen") {
      try {
        await api("unseen", { id: pid });
        autoSeenSent.delete(`${pid}:${p.version}`);
        await refresh();
        toast("已恢复为未读");
      } catch (err) {
        toast(err.message || "操作失败");
      }
    } else if (mAct === "seen") {
      await act("seen", null, { id: pid, version: p.version });
      toast("已标记为已读");
    } else if (mAct === "claim") {
      await act("claim", null, { id: pid, version: p.version });
      toast("已由你认领");
    } else if (mAct === "archive") {
      try {
        await api("archive", { id: pid });
        if (route().startsWith(`post/${pid}`)) {
          navState.pendingDirection = "pop";
          location.hash = navState.stack.at(-1) || "home";
        }
        await refresh();
        toast("动态已归档", {
          label: "撤销",
          onClick: async () => {
            try {
              await api("unarchive", { id: pid });
              await refresh();
              toast("已恢复动态");
            } catch (err) {
              toast(err.message || "恢复失败");
            }
          },
        });
      } catch (err) {
        toast(err.message || "归档失败");
      }
    }
    return;
  }

  if (activeMoreTrigger && !e.target.closest("#post-more-menu")) {
    closePostMoreMenu();
  }

  const copyBtn = e.target.closest("[data-copy-text]");
  if (copyBtn) {
    try {
      await navigator.clipboard.writeText(copyBtn.dataset.copyText);
      toast("已复制到剪贴板");
      if (copyBtn.dataset.copyLabel) {
        clearTimeout(copyBtn._copyTimer);
        copyBtn.classList.add("is-copied");
        copyBtn.innerHTML = `${icon("check", 13)}<span>已复制</span>`;
        copyBtn._copyTimer = setTimeout(() => {
          if (copyBtn.isConnected) {
            copyBtn.classList.remove("is-copied");
            copyBtn.innerHTML = `${icon("copy", 13)}<span>${esc(copyBtn.dataset.copyLabel)}</span>`;
          }
        }, 1600);
      }
    } catch {
      toast("复制失败");
    }
    return;
  }

  const emptyReplyBtn = e.target.closest("[data-reply-post]");
  if (emptyReplyBtn) {
    openComposeSheet({
      action: "reply",
      id: +emptyReplyBtn.dataset.replyPost,
      version: +emptyReplyBtn.dataset.replyVer,
    });
    return;
  }

  const replyCommentBtn = e.target.closest("[data-reply-comment]");
  if (replyCommentBtn) {
    openComposeSheet({
      action: "reply",
      id: +replyCommentBtn.dataset.postId,
      version: +replyCommentBtn.dataset.postVersion,
      parentId: +replyCommentBtn.dataset.replyComment,
      targetUser: replyCommentBtn.dataset.replyUser,
    });
    return;
  }

  const actionBtn = e.target.closest("button[data-action]");
  if (actionBtn) {
    const action = actionBtn.dataset.action;
    const article = actionBtn.closest("article");

    if (
      action === "release" &&
      article &&
      state &&
      article.dataset.owner &&
      article.dataset.owner !== state.u
    ) {
      if (actionBtn.dataset.confirmRelease !== "1") {
        actionBtn.dataset.confirmRelease = "1";
        actionBtn.classList.add("btn-confirm-danger");
        const targetName = profileOf(article.dataset.owner).name;
        actionBtn.innerHTML = `${icon("rotate-ccw", 13)}<span>确认释放 ${esc(targetName)}？</span>`;
        clearTimeout(actionBtn._confirmTimer);
        actionBtn._confirmTimer = setTimeout(() => {
          if (actionBtn.isConnected && actionBtn.dataset.confirmRelease === "1") {
            actionBtn.dataset.confirmRelease = "";
            actionBtn.classList.remove("btn-confirm-danger");
            actionBtn.innerHTML = `${icon("rotate-ccw", 13)}<span>释放</span>`;
          }
        }, 3500);
        return;
      }
    }

    if (action === "seen" && actionBtn.classList.contains("is-acked")) {
      toast("该动态已标记知悉");
      return;
    }
    if (action === "reply" || action === "resolve") {
      openComposeSheet({
        action,
        id: +article.dataset.id,
        version: +article.dataset.version,
      });
    } else {
      act(action, actionBtn);
    }
    return;
  }

  if (e.target.closest("#pulse-drawer a")) {
    const drawer = $("#pulse-drawer");
    if (drawer?.open) drawer.close();
    return;
  }

  const openCard = e.target.closest("[data-open-post]");
  if (openCard) {
    if (e.target.closest("a, button, input, textarea, summary, details, .more-menu")) return;
    if (window.getSelection()?.toString()) return;
    const dest = openCard.dataset.openPost;
    location.hash = dest.startsWith("post/") ? dest : "post/" + dest;
  }
});

document.addEventListener(
  "keydown",
  (e) => {
    if (ac.menu && ac.items.length) {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        ac.index = (ac.index + 1) % ac.items.length;
        renderAutocomplete();
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        ac.index = (ac.index - 1 + ac.items.length) % ac.items.length;
        renderAutocomplete();
        return;
      }
      if ((e.key === "Enter" || e.key === "Tab") && !e.isComposing) {
        e.preventDefault();
        e.stopPropagation();
        applyAutocomplete(ac.items[ac.index]);
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        closeAutocomplete();
        return;
      }
    }

    const moreMenu = $("#post-more-menu");
    const moreOpen = moreMenu && (moreMenu.matches?.(":popover-open") || moreMenu.classList.contains("is-open"));
    if (moreOpen) {
      const items = $$("#post-more-list button:not(:disabled)");
      if (["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key) && items.length) {
        e.preventDefault();
        const cur = items.indexOf(document.activeElement);
        const nextIdx =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? items.length - 1
              : cur < 0
                ? 0
                : (cur + (e.key === "ArrowUp" ? -1 : 1) + items.length) % items.length;
        items[nextIdx].focus({ preventScroll: true });
        return;
      }
      if (e.key === "Escape") {
        e.preventDefault();
        closePostMoreMenu(true);
        return;
      }
      if (e.key === "Tab") {
        closePostMoreMenu(false);
      }
    }

    const active = document.activeElement;
    if (e.key === "ArrowDown" && active?.matches("[data-more-post]")) {
      e.preventDefault();
      openPostMoreMenu(active, +active.dataset.morePost, true);
      return;
    }

    const inField = active && active.matches("input, textarea");

    if (
      (e.key === "ArrowLeft" || e.key === "ArrowRight") &&
      active?.matches('[role="radio"]')
    ) {
      const group = active.closest('[role="radiogroup"]');
      if (group) {
        const radios = $$('[role="radio"]', group);
        const idx = radios.indexOf(active);
        if (idx >= 0 && radios.length > 1) {
          e.preventDefault();
          const next = radios[(idx + (e.key === "ArrowRight" ? 1 : -1) + radios.length) % radios.length];
          const selector = next.dataset.setTheme
            ? `[data-set-theme="${next.dataset.setTheme}"]`
            : next.dataset.setDensity
              ? `[data-set-density="${next.dataset.setDensity}"]`
              : next.dataset.loginStage
                ? `[data-login-stage="${next.dataset.loginStage}"]`
                : null;
          next.click();
          if (selector) $(selector)?.focus();
          return;
        }
      }
    }

    if ((e.metaKey || e.ctrlKey) && e.key === "Enter" && active?.matches("textarea")) {
      const form = active.closest("form");
      if (form) {
        e.preventDefault();
        form.requestSubmit();
      }
      return;
    }

    if (e.key === "Escape") {
      if (query) {
        query = "";
        renderApp();
        if (active?.matches("[data-search-input]")) active.blur();
      }
      return;
    }

    if (inField || !state) return;

    if (e.key === "/") {
      const visibleSearch = $$("[data-search-input]").find((el) => el.offsetParent !== null);
      if (visibleSearch) {
        e.preventDefault();
        visibleSearch.focus();
      }
    }
  },
  true,
);

window.addEventListener("hashchange", () => {
  const prev = navState.lastRoute;
  if (prev) navState.scrollByRoute.set(prev, window.scrollY);

  query = "";
  editingProfile = false;
  editingSettingsProfile = false;
  editingPassword = false;
  passwordError = "";
  creatingToken = false;
  closeAutocomplete();
  closePostMoreMenu();
  closeComposeSheet();

  const r = route();
  const pr = parsePostRoute(r);
  if (!pr) unreadSnapshots.clear();
  if (r.startsWith("u/")) profileTab = "posts";

  const prevDepth = routeDepth(prev);
  const nextDepth = routeDepth(r);
  let direction = navState.pendingDirection;
  navState.pendingDirection = null;

  if (nextDepth === 0) {
    navState.stack = [];
    if (!direction) direction = prevDepth > 0 ? "pop" : "none";
  } else if (navState.stack.at(-1) === r) {
    navState.stack.pop();
    if (!direction) direction = "pop";
  } else if (nextDepth > prevDepth) {
    if (prev && navState.stack.at(-1) !== prev) navState.stack.push(prev);
    if (!direction) direction = "push";
  } else if (nextDepth < prevDepth) {
    while (navState.stack.length && routeDepth(navState.stack.at(-1)) >= nextDepth) {
      navState.stack.pop();
    }
    if (!direction) direction = "pop";
  } else {
    if (!direction) direction = "none";
  }

  navState.lastRoute = r;

  const restoreScroll = () => {
    if (pr?.focusReplyId) return;
    if (direction === "pop" && navState.scrollByRoute.has(r)) {
      window.scrollTo(0, navState.scrollByRoute.get(r));
    } else {
      window.scrollTo(0, 0);
    }
  };

  if (state) {
    navigateWithTransition(direction, () => {
      renderApp();
      restoreScroll();
    });
  } else {
    restoreScroll();
    refresh();
  }
});

refresh();
setInterval(() => {
  if (state && !document.hidden) refresh(true);
}, 20000);
