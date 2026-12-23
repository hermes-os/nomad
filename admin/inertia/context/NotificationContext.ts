import { createContext, useContext } from "react";

export interface Notification {
  message: string;
  type: "error" | "success" | "info";
  /** Milliseconds the toast stays, paused while the pointer or focus is on the toasts. Defaults
   * to 5 s, or 10 s for an error; 0 keeps it until dismissed. */
  duration?: number;
}

export interface NotificationContextType {
  notifications: Notification[];
  addNotification: (notification: Notification) => void;
  removeNotification: (id: string) => void;
  removeAllNotifications: () => void;
}

export const NotificationContext = createContext<
  NotificationContextType | undefined
>(undefined);

export const useNotifications = () => {
  const context = useContext(NotificationContext);
  if (!context) {
    throw new Error(
      "useNotifications must be used within a NotificationProvider"
    );
  }
  return context;
};
