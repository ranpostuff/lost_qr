import {initializeApp} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {initializeFirestore,persistentLocalCache,persistentMultipleTabManager,getDoc,collection,addDoc,setDoc,onSnapshot,doc,updateDoc,deleteDoc} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import {getAuth,signInWithEmailAndPassword,signOut,onAuthStateChanged} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";

/* ===== Firebase config: copied unchanged from lost_qr (project astig-qr) ===== */
const app=initializeApp({
  apiKey:"AIzaSyBiocwydzYmFKteLjKHoQaDYEAEI557dhQ",
  authDomain:"astig-qr.firebaseapp.com",
  projectId:"astig-qr",
  storageBucket:"astig-qr.firebasestorage.app",
  messagingSenderId:"671736982428",
  appId:"1:671736982428:web:b7f8ec12bb51c5044af659"
}),db=initializeFirestore(app,{localCache:persistentLocalCache({tabManager:persistentMultipleTabManager()})}),auth=getAuth(app);
export {app,db,auth,getDoc,collection,addDoc,setDoc,onSnapshot,doc,updateDoc,deleteDoc,signInWithEmailAndPassword,signOut,onAuthStateChanged};
