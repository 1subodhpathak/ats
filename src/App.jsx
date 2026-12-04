import { useEffect } from "react";
import { BrowserRouter } from "react-router-dom";
import { useAuth } from "@clerk/clerk-react";

import AppRoutes from "./routes/AppRoutes";
import PageVisitTracker from "./components/common/PageVisitTracker";

function AuthStoreSynchronizer() {
  const { getToken, userId, isLoaded } = useAuth();

  useEffect(() => {
    if (isLoaded) {
      window.clerkGetToken = getToken;
      window.clerkUserId = userId;
    }
  }, [isLoaded, userId, getToken]);

  return null;
}

function App() {
  return (
    <BrowserRouter
      future={{
        v7_startTransition: true,
        v7_relativeSplatPath: true,
      }}
    >
      <AuthStoreSynchronizer />
      <PageVisitTracker site="ats" />
      <AppRoutes />
    </BrowserRouter>
  );
}

export default App;
