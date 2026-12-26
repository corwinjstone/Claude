// net-firebase.js — online tables on Firebase, for the public website version of the game.
// It offers the same small interface the game uses with Claude's database (doc → onSnapshot / set / update / get),
// plus claimSeat, which takes a seat inside a transaction so two people can never sit in the same seat at once.
// Players sign in anonymously: they only type a name, and Firebase gives each device a private id.

const V = '10.12.2';
const BASE = `https://www.gstatic.com/firebasejs/${V}/`;

export async function startFirebase(config) {
  const [{ initializeApp }, auth, fs] = await Promise.all([
    import(BASE + 'firebase-app.js'),
    import(BASE + 'firebase-auth.js'),
    import(BASE + 'firebase-firestore.js'),
  ]);
  const app = initializeApp(config);
  const a = auth.getAuth(app);
  const cred = a.currentUser ? { user: a.currentUser } : await auth.signInAnonymously(a);
  const uid = cred.user.uid;
  const store = fs.getFirestore(app);

  // Firestore keeps no undefined values; game state is plain JSON, so a JSON round trip cleans it
  const clean = d => JSON.parse(JSON.stringify(d));
  // a patch like { seats: { 2: {...} } } merges one seat: write it as the field path "seats.2"; null removes it
  const flatten = o => {
    const out = {};
    for (const [k, v] of Object.entries(o)) {
      if (v && typeof v === 'object' && !Array.isArray(v)) {
        for (const [k2, v2] of Object.entries(v)) out[k + '.' + k2] = v2 === null ? fs.deleteField() : clean(v2);
      } else out[k] = v === null ? fs.deleteField() : clean(v);
    }
    return out;
  };
  const wrap = s => ({ exists: s.exists(), metadata: { fromCache: s.metadata.fromCache }, data: () => s.data() });

  const db = {
    doc(path) {
      const ref = fs.doc(store, path);
      return {
        onSnapshot: (cb, err) => fs.onSnapshot(ref, s => cb(wrap(s)), err),
        set: d => fs.setDoc(ref, clean(d)),
        update: o => fs.updateDoc(ref, flatten(o)),
        get: async () => wrap(await fs.getDoc(ref)),
        // take seat i for this player, leaving any other seat they held; false if someone got there first
        claimSeat: (i, seat) => fs.runTransaction(store, async tx => {
          const s = await tx.get(ref); if (!s.exists()) return false;
          const st = s.data(); if (st.seats && st.seats[i]) return false;
          const upd = { ['seats.' + i]: clean(seat) };
          for (let j = 0; j < 4; j++) if (j !== i && st.seats && st.seats[j] && st.seats[j].uid === seat.uid) upd['seats.' + j] = fs.deleteField();
          tx.update(ref, upd); return true;
        }),
      };
    },
  };
  return { db, uid, user: cred.user };
}
