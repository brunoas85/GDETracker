// src/App.js
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import { AuthProvider, useAuth } from "./AuthContext";
import Home from "./pages/Home";
import ExpedientesPage from "./pages/ExpedientesPage";
import RevisionesPage from "./pages/RevisionesPage";
import ConfigGDE from "./pages/ConfigGDE";
import Login from "./pages/Login";
import SetPassword from "./pages/SetPassword";
import Navbar from "./components/Navbar";

function AppShell() {
  const { session, loading, necesitaPassword } = useAuth();

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center text-gray-400">
        Cargando…
      </div>
    );
  }

  if (!session) {
    return <Login />;
  }

  if (necesitaPassword) {
    return <SetPassword />;
  }

  return (
    <>
      <Navbar />
      <div className="min-h-screen bg-gray-50 pt-16">
        {/* padding para que no tape el navbar fijo */}
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/expedientes" element={<ExpedientesPage />} />
          <Route path="/revisiones" element={<RevisionesPage />} />
          <Route path="/config" element={<ConfigGDE />} />
        </Routes>
      </div>
    </>
  );
}

function App() {
  return (
    <Router>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </Router>
  );
}

export default App;
