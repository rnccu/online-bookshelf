// 儲存層：有 Firebase 設定時用 Google 登入 + Firestore（每位使用者一個私人空間），
// 否則退回 localStorage 本機模式。兩者提供相同介面。
import { firebaseConfig } from "./config.js?v=20261203130542";

const FB = "https://www.gstatic.com/firebasejs/10.12.2";

/**
 * @param {(books:object[], words:object[]) => void} onData
 * @param {(state:{mode:string,user?:object,message?:string}) => void} onAuth
 */
export async function createStore(onData, onAuth) {
  if (!firebaseConfig) return localStore(onData, onAuth);
  try {
    return await firebaseStore(onData, onAuth);
  } catch (e) {
    console.error(e);
    onAuth({ mode: "local", message: "Firebase 載入失敗，暫時改用本機模式。" });
    return localStore(onData, () => {});
  }
}

/** 範例模式：不登入也能試用，資料只存在這台裝置，和雲端帳號完全分開 */
export function demoStore(onData, onAuth) {
  const K = "online-bookshelf-demo";
  let has = false;
  try { has = !!localStorage.getItem(K); } catch { /* ignore */ }
  if (!has) {
    const m = { books: {}, words: {} };
    DEMO_BOOKS.forEach((b, i) => { m.books["demo" + i] = { notes: [], addedAt: "2026-11-01", ...b }; });
    m.books.demo0.notes = [{ id: "n1", page: "54", at: "2026-11-12", text: "習慣是自我提升的複利。每天進步一點點，一年後的差距不是線性的。" }];
    m.books.demo1.notes = [{ id: "n2", page: "88", at: "2026-11-15", text: "阿德勒認為，所有的煩惱都來自人際關係。課題分離的意思是：先分清楚這是誰的課題，別人怎麼看我，是別人的課題，我能決定的只有自己要怎麼做。真正的自由，就是不怕被別人討厭。" }];
    m.words.wdemo = { word: "compound", phonetic: "/ˈkɒm.paʊnd/", pos: "noun, verb, adjective", zh: "複利；複合物", def: "Made up of multiple parts or ingredients.", example: "Habits are the compound interest of self-improvement.", bookId: "demo0", score: 1, at: "2026-11-12T10:00:00Z" };
    try { localStorage.setItem(K, JSON.stringify(m)); } catch { /* ignore */ }
  }
  const s = localStore(onData, () => {}, K);
  onAuth({ mode: "demo" });
  return { ...s, mode: "demo", reset() { try { localStorage.removeItem(K); } catch { /* ignore */ } } };
}

const OL = id => `https://covers.openlibrary.org/b/id/${id}-L.jpg`;
const DEMO_BOOKS = [
  { title: "Atomic Habits", author: "James Clear", isbn: "9780735211292", pages: 320, current: 120, status: "reading", lang: "en", dewey: "155.24", deweyMain: 100, cover: OL(12886417) },
  { title: "被討厭的勇氣", author: "岸見一郎、古賀史健", isbn: "9789861371955", pages: 304, current: 304, status: "done", lang: "zh", dewey: "158", deweyMain: 100, ccl: "177.2", cclMain: 100, cover: OL(11565556) },
  { title: "1984", author: "George Orwell", isbn: "9780451524935", pages: 318, current: 46, status: "reading", lang: "en", dewey: "823.912", deweyMain: 800, cover: OL(15257377) },
  { title: "哈利波特：神秘的魔法石", author: "J. K. Rowling", isbn: "9789573317241", pages: 302, current: 0, status: "want", lang: "zh", dewey: "823.92", deweyMain: 800, ccl: "873.57", cclMain: 800, cover: OL(15155833) },
  { title: "Pride and Prejudice", author: "Jane Austen", isbn: "9780141439518", pages: 351, current: 0, status: "want", lang: "en", dewey: "823.7", deweyMain: 800, cover: OL(14348537) },
  { title: "Clean Code", author: "Robert C. Martin", isbn: "", pages: 464, current: 210, status: "reading", lang: "en", dewey: "005.1", deweyMain: 0, cover: "" },
  { title: "人類大歷史", author: "哈拉瑞", isbn: "", pages: 464, current: 0, status: "want", lang: "zh", dewey: "909", deweyMain: 900, cover: "" },
  { title: "設計的心理學", author: "唐納．諾曼", isbn: "", pages: 400, current: 88, status: "reading", lang: "zh", dewey: "745.2", deweyMain: 700, cover: "" }
];

function localStore(onData, onAuth, K = "online-bookshelf-v1") {
  let m = { books: {}, words: {} };
  try { m = { ...m, ...JSON.parse(localStorage.getItem(K) || "{}") }; } catch { /* 無法讀取就從空的開始 */ }
  const save = () => { try { localStorage.setItem(K, JSON.stringify(m)); } catch { /* 隱私模式等情況 */ } };
  const emit = () => onData(
    Object.entries(m.books).map(([id, d]) => ({ id, ...d })),
    Object.entries(m.words).map(([id, d]) => ({ id, ...d }))
  );
  onAuth({ mode: "local" });
  setTimeout(emit, 0);
  const put = kind => async (id, d) => { m[kind][id] = d; save(); emit(); };
  const del = kind => async id => { delete m[kind][id]; save(); emit(); };
  return {
    mode: "local",
    putBook: put("books"), delBook: del("books"),
    putWord: put("words"), delWord: del("words"),
    signIn: null, signOut: null
  };
}

async function firebaseStore(onData, onAuth) {
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import(`${FB}/firebase-app.js`),
    import(`${FB}/firebase-auth.js`),
    import(`${FB}/firebase-firestore.js`)
  ]);
  const app = initializeApp(firebaseConfig);
  const a = auth.getAuth(app);
  const db = fs.getFirestore(app);
  // 開發測試用：只有在本機網址加上 ?emu 才改連 Firebase 模擬器，正式網站不會觸發
  if (/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && new URLSearchParams(location.search).has("emu")) {
    auth.connectAuthEmulator(a, "http://127.0.0.1:9099", { disableWarnings: true });
    fs.connectFirestoreEmulator(db, "127.0.0.1", 8080);
  }
  let uid = null, unsubs = [];
  let books = [], words = [];

  auth.onAuthStateChanged(a, user => {
    unsubs.forEach(u => u()); unsubs = [];
    books = []; words = [];
    uid = user?.uid || null;
    onAuth({ mode: "cloud", user: user ? { name: user.displayName, email: user.email, photo: user.photoURL } : null });
    // 登出時清空畫面；登入時等雲端第一批資料回來再畫，避免閃出「書櫃是空的」
    if (!uid) { onData([], []); return; }
    const col = name => fs.collection(db, "users", uid, name);
    const got = new Set();
    const sub = (name, set) => fs.onSnapshot(col(name),
      snap => { set(snap.docs.map(d => ({ id: d.id, ...d.data() }))); got.add(name); if (got.size === 2) onData(books, words); },
      err => onAuth({ mode: "cloud", user: { name: user.displayName }, message: "讀取失敗：" + err.code }));
    unsubs.push(sub("books", v => (books = v)), sub("words", v => (words = v)));
  });

  const need = () => { if (!uid) throw new Error("請先登入"); };
  const Google = () => new auth.GoogleAuthProvider();
  // 刪除帳號：先刪掉雲端所有書籍與單字（帳號刪除後就沒有權限刪資料了），再刪除登入帳號
  async function wipeData() {
    for (const name of ["books", "words"]) {
      const snap = await fs.getDocs(fs.collection(db, "users", uid, name));
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = fs.writeBatch(db);
        snap.docs.slice(i, i + 400).forEach(d => batch.delete(d.ref));
        await batch.commit();
      }
    }
  }
  const put = name => async (id, d) => { need(); await fs.setDoc(fs.doc(db, "users", uid, name, id), d); };
  const del = name => async id => { need(); await fs.deleteDoc(fs.doc(db, "users", uid, name, id)); };
  return {
    mode: "cloud",
    putBook: put("books"), delBook: del("books"),
    putWord: put("words"), delWord: del("words"),
    signIn: () => auth.signInWithPopup(a, Google()),
    signOut: () => auth.signOut(a),
    /** 回傳 "done"；登入太久需要重新驗證時回傳 "reauth"（資料已刪除，帳號尚未刪除） */
    async deleteAccount() {
      need();
      await wipeData();
      try { await auth.deleteUser(a.currentUser); return "done"; }
      catch (e) { if (e.code === "auth/requires-recent-login") return "reauth"; throw e; }
    },
    // 必須直接由點擊觸發，Safari 才不會擋下登入視窗
    async reauthAndDelete() {
      await auth.reauthenticateWithPopup(a.currentUser, Google());
      if (uid) await wipeData();   // 重新驗證期間若又寫入資料，一併清掉
      await auth.deleteUser(a.currentUser);
    }
  };
}
