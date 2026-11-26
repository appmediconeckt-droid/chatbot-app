import { useCallback, useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import axiosInstance from '../axiosConfig';

// Whether the signed-in account has a password. The backend sends
// `hasPassword` on the user (login response → AsyncStorage 'userData', and
// GET /api/auth/getUser/:id). A first-time Google sign-in has none, so the
// settings offer "Add Password" only then and "Change Password" only after.
//
// Returns { hasPassword, markPasswordSet }:
//   hasPassword  true / false, or null while unknown (older data without the
//                field) — callers then show both options, as before.
//   markPasswordSet()  call after a password is added: flips it to true here
//                and in the stored userData, so "Add Password" goes away.

const readFlag = (user) => {
  const value = user?.hasPassword ?? user?.user?.hasPassword ?? user?.data?.hasPassword;
  return typeof value === 'boolean' ? value : null;
};

// Every mounted copy of the hook (e.g. doctor Settings and Privacy & Security)
// hears markPasswordSet, so none keeps offering "Add Password".
const listeners = new Set();

const readUserId = (user) => user?._id || user?.id || user?.user?._id || user?.user?.id || '';

export default function useHasPassword() {
  const [hasPassword, setHasPassword] = useState(null);

  useEffect(() => {
    const onSet = () => setHasPassword(true);
    listeners.add(onSet);
    return () => { listeners.delete(onSet); };
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      let stored = null;
      try {
        stored = JSON.parse((await AsyncStorage.getItem('userData')) || 'null');
      } catch {
        stored = null;
      }
      const cached = readFlag(stored);
      if (active && cached !== null) setHasPassword(cached);

      // Fresh value: a password may have been added on the web or another phone.
      try {
        const userId = (await AsyncStorage.getItem('userId')) || readUserId(stored);
        if (!userId) return;
        const res = await axiosInstance.get(`/api/auth/getUser/${userId}`);
        const fresh = readFlag(res.data?.user);
        if (active && fresh !== null) setHasPassword(fresh);
      } catch {
        // Keep the stored value.
      }
    })();
    return () => { active = false; };
  }, []);

  const markPasswordSet = useCallback(async () => {
    listeners.forEach((notify) => notify());
    try {
      const stored = JSON.parse((await AsyncStorage.getItem('userData')) || 'null');
      if (stored && typeof stored === 'object') {
        await AsyncStorage.setItem('userData', JSON.stringify({ ...stored, hasPassword: true }));
      }
    } catch {
      // The next getUser call reports it anyway.
    }
  }, []);

  return { hasPassword, markPasswordSet };
}
