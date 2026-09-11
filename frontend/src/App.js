// src/App.js
import { BrowserRouter as Router, Routes, Route } from "react-router-dom";
import Home from "./pages/Home";
import ExpedientesPage from "./pages/ExpedientesPage";
import RevisionesPage from "./pages/RevisionesPage";
import Navbar from "./components/Navbar";

function App() {
  return (
    <Router>
      <Navbar />
      <div className="min-h-screen bg-gray-50 pt-16">
        {/* padding para que no tape el navbar fijo */}
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/expedientes" element={<ExpedientesPage />} />
          <Route path="/revisiones" element={<RevisionesPage />} />
        </Routes>
      </div>
    </Router>
  );
}

export default App;
