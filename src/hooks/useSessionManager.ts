import { useEffect, useState, useCallback, useRef } from 'react';
import { Session } from '@supabase/supabase-js';
import { supabase } from '@/integrations/supabase/client';

const SESSION_WARNING_THRESHOLD = 3 * 60 * 1000; // 3 minutes before expiry
const EXPIRY_CHECK_INTERVAL = 60 * 1000; // Check every 60 seconds (in-memory only, 0 network/DB calls)

interface UseSessionManagerReturn {
  sessionExpiringSoon: boolean;
  timeUntilExpiry: number | null;
  refreshSession: () => Promise<boolean>;
}

export const useSessionManager = (session: Session | null): UseSessionManagerReturn => {
  const [sessionExpiringSoon, setSessionExpiringSoon] = useState(false);
  const [timeUntilExpiry, setTimeUntilExpiry] = useState<number | null>(null);
  const isRefreshingRef = useRef(false);

  // Manual or demand-driven refresh
  const refreshSession = useCallback(async (): Promise<boolean> => {
    if (isRefreshingRef.current) return false;
    isRefreshingRef.current = true;
    try {
      const { data, error } = await supabase.auth.refreshSession();
      if (error) {
        console.error('Session refresh failed:', error);
        return false;
      }
      console.log('Session refreshed successfully');
      setSessionExpiringSoon(false);
      return true;
    } catch (error) {
      console.error('Session refresh error:', error);
      return false;
    } finally {
      isRefreshingRef.current = false;
    }
  }, []);

  const checkSessionExpiry = useCallback(() => {
    if (!session?.expires_at) {
      setSessionExpiringSoon(false);
      setTimeUntilExpiry(null);
      return;
    }

    const expiresAt = session.expires_at * 1000; // Convert to milliseconds
    const now = Date.now();
    const remaining = expiresAt - now;

    setTimeUntilExpiry(remaining > 0 ? remaining : 0);

    // Only flag expiring soon if within the warning threshold and not expired yet
    if (remaining <= SESSION_WARNING_THRESHOLD && remaining > 0) {
      setSessionExpiringSoon(true);
    } else {
      setSessionExpiringSoon(false);
    }
  }, [session]);

  // Periodic memory check (does NOT issue network or DB calls)
  useEffect(() => {
    if (!session) {
      setSessionExpiringSoon(false);
      setTimeUntilExpiry(null);
      return;
    }

    // Initial check in memory
    checkSessionExpiry();

    const intervalId = setInterval(() => {
      checkSessionExpiry();
    }, EXPIRY_CHECK_INTERVAL);

    return () => clearInterval(intervalId);
  }, [session, checkSessionExpiry]);

  // Sync state when Supabase's native auto-refresh updates the session
  useEffect(() => {
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (event === 'TOKEN_REFRESHED' && newSession) {
        setSessionExpiringSoon(false);
      }
    });

    return () => {
      subscription.unsubscribe();
    };
  }, []);

  return {
    sessionExpiringSoon,
    timeUntilExpiry,
    refreshSession,
  };
};

