import { CoachingApp } from '@coaching/mobile';

// Everything lives in @coaching/mobile; this app only says who it is for and where the API is.
export default function App() {
  return (
    <CoachingApp
      role="teacher"
      apiUrl={process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3000'}
    />
  );
}
