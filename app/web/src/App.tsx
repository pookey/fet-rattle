import { useQuery } from "@tanstack/react-query";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router";
import { api, ApiError, type AppConfig, type Me } from "./api";
import { Shell } from "./components/Shell";
import { SignIn } from "./pages/SignIn";
import { Timetables } from "./pages/Timetables";
import { TimetablePage } from "./pages/Timetable";
import { Spinner } from "./components/ui";
import { People } from "./pages/People";
import { Admin } from "./pages/Admin";

export function useMe() {
  return useQuery({
    queryKey: ["me"],
    queryFn: async () => {
      try {
        return await api.get<Me>("/me");
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) return null;
        throw e;
      }
    },
  });
}

export function useConfig() {
  return useQuery({ queryKey: ["config"], queryFn: () => api.get<AppConfig>("/config"), staleTime: Infinity });
}

export function App() {
  const me = useMe();
  if (me.isLoading) {
    return (
      <div className="grid h-screen place-items-center">
        <Spinner />
      </div>
    );
  }
  if (!me.data) return <SignIn />;
  const org = me.data.orgs[0];
  return (
    <BrowserRouter>
      <Routes>
        <Route element={<Shell me={me.data} />}>
          <Route index element={org ? <Navigate to={`/o/${org.id}`} replace /> : <NoOrg me={me.data} />} />
          <Route path="/admin" element={<Admin me={me.data} />} />
          <Route path="/o/:org" element={<Timetables />} />
          <Route path="/o/:org/people" element={<People me={me.data} />} />
          <Route path="/o/:org/t/:tt/*" element={<TimetablePage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Route>
      </Routes>
    </BrowserRouter>
  );
}

function NoOrg({ me }: { me: Me }) {
  return (
    <div className="mx-auto max-w-lg p-10 text-center">
      <h1 className="text-xl font-semibold">You're not in an organisation yet</h1>
      <p className="muted mt-2">
        Ask an owner of your school's organisation to invite <strong className="font-medium">{me.person.email}</strong>, then sign in again.
      </p>
      {me.admin && (
        <Link className="btn-primary mt-6" to="/admin">
          Make an organisation
        </Link>
      )}
    </div>
  );
}
