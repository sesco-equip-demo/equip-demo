// يتم تعبئة هذه القيم من مشروع Firebase (Project settings > Your apps > Web app)
export const firebaseConfig = {
  apiKey: "",
  authDomain: "",
  projectId: "",
  storageBucket: "",
  messagingSenderId: "",
  appId: ""
};
export const IS_CONFIGURED = Boolean(firebaseConfig.apiKey && firebaseConfig.projectId);
