export interface UserView {
  id: string;
  email: string | null;
  displayName: string;
  locale: string;
  units: "metric" | "imperial";
  currency: string;
  notificationsOptIn: boolean;
}
