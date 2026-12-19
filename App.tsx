import { Ionicons } from '@expo/vector-icons';
import {
  AudioModule,
  RecordingPresets,
  setAudioModeAsync,
  useAudioRecorder,
} from 'expo-audio';
import Constants from 'expo-constants';
import { File, Paths } from 'expo-file-system';
import * as Linking from 'expo-linking';
import * as Notifications from 'expo-notifications';
import * as Sharing from 'expo-sharing';
import * as Speech from 'expo-speech';
import { StatusBar } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { type ComponentProps, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  BackHandler,
  Image,
  Keyboard,
  PermissionsAndroid,
  type Permission,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import WebView, { type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';
import type { ShouldStartLoadRequest } from 'react-native-webview/lib/WebViewTypes';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: true,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

const DEFAULT_APP_URL = 'https://skill-bridge-frontend-swart.vercel.app';
const DEFAULT_APP_HOST = 'skill-bridge-frontend-swart.vercel.app';
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function resolveAppUrlConfig(): { appUrl: string; appHost: string } {
  const raw = (process.env.EXPO_PUBLIC_APP_URL?.trim() || DEFAULT_APP_URL).replace(/\/+$/, '');
  try {
    const parsed = new URL(raw);
    const isAllowed = parsed.protocol === 'https:' || (__DEV__ && parsed.protocol === 'http:');
    if (isAllowed && parsed.host) {
      return { appUrl: raw, appHost: parsed.host };
    }
  } catch {
    // EXPO_PUBLIC_APP_URL malformed — fall back to production Cloud URL.
  }
  return { appUrl: DEFAULT_APP_URL, appHost: DEFAULT_APP_HOST };
}

const { appUrl: APP_URL, appHost: APP_HOST } = resolveAppUrlConfig();

const DEFAULT_BRAND_COLOR = '#ad222b';
const DEFAULT_ACCENT_TINT = 'rgba(173, 34, 43, 0.11)';

type IoniconName = ComponentProps<typeof Ionicons>['name'];
type AppRole = 'guest' | 'student' | 'company' | 'lecturer' | 'admin';
type ResolvedTheme = 'light' | 'dark';

interface NavTab {
  key: string;
  label: string;
  path: string;
  activeIcon: IoniconName;
  inactiveIcon: IoniconName;
  matchPrefixes: string[];
  exact?: boolean;
  badge?: number;
}

interface WebBridgeMessage {
  type?: string;
  role?: AppRole;
  unreadCount?: number;
  hideBottomBar?: boolean;
  pathname?: string;
  locale?: string;
  resolvedTheme?: ResolvedTheme;
  accentPrimary?: string;
  accentTint?: string;
  tabLabels?: Record<string, string>;
  isOpen?: boolean;
  isDntuOnly?: boolean;
  fileName?: string;
  mimeType?: string;
  base64?: string;
  text?: string;
  rate?: number;
  lang?: string;
}

const ROLE_TABS: Record<AppRole, Omit<NavTab, 'badge'>[]> = {
  guest: [
    {
      key: 'home',
      label: 'Trang chủ',
      path: '/',
      activeIcon: 'home',
      inactiveIcon: 'home-outline',
      matchPrefixes: ['/'],
      exact: true,
    },
    {
      key: 'projects',
      label: 'Đề tài',
      path: '/projects',
      activeIcon: 'briefcase',
      inactiveIcon: 'briefcase-outline',
      matchPrefixes: ['/projects'],
    },
    {
      key: 'news',
      label: 'Tin tức',
      path: '/news',
      activeIcon: 'newspaper',
      inactiveIcon: 'newspaper-outline',
      matchPrefixes: ['/news'],
    },
    {
      key: 'companies',
      label: 'Đối tác',
      path: '/companies',
      activeIcon: 'business',
      inactiveIcon: 'business-outline',
      matchPrefixes: ['/companies'],
    },
    {
      key: 'login',
      label: 'Tài khoản',
      path: '/login',
      activeIcon: 'person',
      inactiveIcon: 'person-outline',
      matchPrefixes: ['/login', '/register', '/forgot-password', '/reset-password', '/verify-email'],
    },
  ],
  student: [
    {
      key: 'st-dashboard',
      label: 'Tổng quan',
      path: '/student/dashboard',
      activeIcon: 'grid',
      inactiveIcon: 'grid-outline',
      matchPrefixes: ['/student/dashboard', '/student/assistant'],
    },
    {
      key: 'st-projects',
      label: 'Sàn đề tài',
      path: '/student/projects',
      activeIcon: 'compass',
      inactiveIcon: 'compass-outline',
      matchPrefixes: ['/student/projects', '/projects'],
    },
    {
      key: 'st-my-projects',
      label: 'Dự án',
      path: '/student/my-projects',
      activeIcon: 'folder-open',
      inactiveIcon: 'folder-open-outline',
      matchPrefixes: [
        '/student/my-projects',
        '/student/workspace',
        '/student/teams',
        '/student/applications',
        '/student/meetings',
        '/student/lecturer-invitations',
      ],
    },
    {
      key: 'st-messages',
      label: 'Hộp thư',
      path: '/student/messages',
      activeIcon: 'chatbubbles',
      inactiveIcon: 'chatbubbles-outline',
      matchPrefixes: ['/student/messages', '/student/notifications'],
    },
    {
      key: 'st-portfolio',
      label: 'Hồ sơ',
      path: '/student/portfolio',
      activeIcon: 'ribbon',
      inactiveIcon: 'ribbon-outline',
      matchPrefixes: ['/student/portfolio', '/student/profile', '/student/settings'],
    },
  ],
  company: [
    {
      key: 'co-dashboard',
      label: 'Tổng quan',
      path: '/company/dashboard',
      activeIcon: 'grid',
      inactiveIcon: 'grid-outline',
      matchPrefixes: ['/company/dashboard', '/company/assistant'],
    },
    {
      key: 'co-projects',
      label: 'Bài toán',
      path: '/company/projects',
      activeIcon: 'briefcase',
      inactiveIcon: 'briefcase-outline',
      matchPrefixes: ['/company/projects', '/company/workspace', '/company/allowance'],
    },
    {
      key: 'co-applications',
      label: 'Ứng viên',
      path: '/company/applications',
      activeIcon: 'people',
      inactiveIcon: 'people-outline',
      matchPrefixes: ['/company/applications', '/company/meetings', '/company/lecturer-invitations'],
    },
    {
      key: 'co-messages',
      label: 'Hộp thư',
      path: '/company/messages',
      activeIcon: 'chatbubbles',
      inactiveIcon: 'chatbubbles-outline',
      matchPrefixes: ['/company/messages', '/company/notifications'],
    },
    {
      key: 'co-profile',
      label: 'Hồ sơ DN',
      path: '/company/profile',
      activeIcon: 'business',
      inactiveIcon: 'business-outline',
      matchPrefixes: ['/company/profile', '/company/settings', '/onboarding'],
    },
  ],
  lecturer: [
    {
      key: 'le-dashboard',
      label: 'Bàn làm việc',
      path: '/lecturer/dashboard',
      activeIcon: 'grid',
      inactiveIcon: 'grid-outline',
      matchPrefixes: ['/lecturer/dashboard', '/lecturer/assistant'],
    },
    {
      key: 'le-projects',
      label: 'Hướng dẫn',
      path: '/lecturer/projects',
      activeIcon: 'folder-open',
      inactiveIcon: 'folder-open-outline',
      matchPrefixes: ['/lecturer/projects', '/lecturer/workspace', '/lecturer/recommendations', '/lecturer/schedule'],
    },
    {
      key: 'le-evaluation',
      label: 'Chấm điểm',
      path: '/lecturer/evaluation',
      activeIcon: 'ribbon',
      inactiveIcon: 'ribbon-outline',
      matchPrefixes: ['/lecturer/evaluation', '/lecturer/skills'],
    },
    {
      key: 'le-messages',
      label: 'Hộp thư',
      path: '/lecturer/messages',
      activeIcon: 'chatbubbles',
      inactiveIcon: 'chatbubbles-outline',
      matchPrefixes: ['/lecturer/messages', '/lecturer/notifications'],
    },
    {
      key: 'le-profile',
      label: 'Cá nhân',
      path: '/lecturer/profile',
      activeIcon: 'person',
      inactiveIcon: 'person-outline',
      matchPrefixes: ['/lecturer/profile', '/lecturer/settings', '/lecturer/help'],
    },
  ],
  admin: [
    {
      key: 'ad-dashboard',
      label: 'Điều hành',
      path: '/admin/dashboard',
      activeIcon: 'grid',
      inactiveIcon: 'grid-outline',
      matchPrefixes: ['/admin/dashboard', '/admin/projects', '/admin/reports', '/admin/finance', '/admin/companies'],
    },
    {
      key: 'ad-projects',
      label: 'Duyệt đề tài',
      path: '/admin/approvals/projects',
      activeIcon: 'checkmark-done-circle',
      inactiveIcon: 'checkmark-done-circle-outline',
      matchPrefixes: ['/admin/approvals/projects'],
    },
    {
      key: 'ad-lecturers',
      label: 'Duyệt GV',
      path: '/admin/approvals/lecturers',
      activeIcon: 'school',
      inactiveIcon: 'school-outline',
      matchPrefixes: ['/admin/approvals/lecturers', '/admin/users'],
    },
    {
      key: 'ad-news',
      label: 'Tin tức',
      path: '/admin/news',
      activeIcon: 'newspaper',
      inactiveIcon: 'newspaper-outline',
      matchPrefixes: ['/admin/news', '/admin/cms', '/admin/catalog'],
    },
    {
      key: 'ad-settings',
      label: 'Hệ thống',
      path: '/admin/settings',
      activeIcon: 'settings',
      inactiveIcon: 'settings-outline',
      matchPrefixes: [
        '/admin/settings',
        '/admin/policies',
        '/admin/audit-logs',
        '/admin/notifications',
        '/admin/messages',
        '/admin/assistant',
        '/admin/ai-assistant',
      ],
    },
  ],
};

// Đánh dấu môi trường Native Mobile App ngay từ trước khi trang render để Web kích hoạt giao diện App riêng.
const BEFORE_LOAD_MOBILE_BRIDGE_JS = `
  (function() {
    window.__SKILLBRIDGE_MOBILE_APP__ = true;
    if (document.documentElement) {
      document.documentElement.setAttribute('data-mobile-app', 'true');
    }
  })();
  true;
`;

const MOBILE_TOUCH_POLISH_JS = `
  (function() {
    window.__SKILLBRIDGE_MOBILE_APP__ = true;
    if (document.documentElement) {
      document.documentElement.setAttribute('data-mobile-app', 'true');
    }
    if (!document.getElementById('sb-mobile-polish') && document.head) {
      var style = document.createElement('style');
      style.id = 'sb-mobile-polish';
      style.textContent = '* { -webkit-tap-highlight-color: transparent; } html, body { overscroll-behavior-y: contain; }';
      document.head.appendChild(style);
    }
    if (!window.__sbBlobInterceptorInstalled) {
      window.__sbBlobInterceptorInstalled = true;
      document.addEventListener('click', function(ev) {
        var el = ev.target;
        while (el && el.tagName !== 'A') el = el.parentElement;
        if (!el || !el.getAttribute) return;
        var href = el.getAttribute('href') || '';
        if (href.indexOf('blob:') !== 0) return;
        ev.preventDefault();
        var fileName = el.getAttribute('download') || ('skillbridge-export-' + Date.now() + '.csv');
        fetch(href)
          .then(function(r) { return r.blob(); })
          .then(function(blob) {
            var reader = new FileReader();
            reader.onloadend = function() {
              var result = typeof reader.result === 'string' ? reader.result : '';
              var comma = result.indexOf(',');
              var base64 = comma >= 0 ? result.slice(comma + 1) : result;
              if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
                window.ReactNativeWebView.postMessage(JSON.stringify({
                  type: 'SB_DOWNLOAD_FILE',
                  fileName: fileName,
                  mimeType: blob.type || 'application/octet-stream',
                  base64: base64
                }));
              }
            };
            reader.readAsDataURL(blob);
          })
          .catch(function() {});
      }, true);
    }
  })();
  true;
`;

function parseUrlInfo(rawUrl: string, currentHost: string): { pathname: string; search: string } {
  try {
    const parsed = new URL(rawUrl);
    if (parsed.host !== currentHost && parsed.host !== APP_HOST) {
      return { pathname: '/', search: '' };
    }
    return { pathname: parsed.pathname || '/', search: parsed.search || '' };
  } catch {
    return { pathname: '/', search: '' };
  }
}

function inferRoleFromPath(pathname: string, currentRole: AppRole): AppRole {
  if (pathname.startsWith('/student')) return 'student';
  if (pathname.startsWith('/company') || pathname.startsWith('/onboarding/company')) return 'company';
  if (pathname.startsWith('/lecturer')) return 'lecturer';
  if (pathname.startsWith('/admin')) return 'admin';
  if (
    pathname.startsWith('/login') ||
    pathname.startsWith('/register') ||
    pathname.startsWith('/forgot-password') ||
    pathname.startsWith('/reset-password') ||
    pathname.startsWith('/verify-email')
  ) {
    return 'guest';
  }
  return currentRole;
}

function isTabActive(tab: NavTab, pathname: string): boolean {
  if (tab.exact) {
    return pathname === tab.path || pathname === '';
  }
  return tab.matchPrefixes.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`));
}

function resolveDeepLinkPath(rawUrl: string, currentHost: string): string | null {
  try {
    const parsed = Linking.parse(rawUrl);
    if (rawUrl.startsWith('http://') || rawUrl.startsWith('https://')) {
      const webUrl = new URL(rawUrl);
      if (webUrl.host !== APP_HOST && webUrl.host !== currentHost) return null;
      return `${webUrl.pathname || '/'}${webUrl.search || ''}`;
    }

    const cleanPath = (parsed.path || '').replace(/^\/+/, '');
    if (!cleanPath || cleanPath.startsWith('auth/google')) {
      return null;
    }

    const search = new URLSearchParams();
    if (parsed.queryParams) {
      for (const [key, val] of Object.entries(parsed.queryParams)) {
        if (typeof val === 'string') {
          search.set(key, val);
        }
      }
    }
    const qs = search.toString();
    return `/${cleanPath}${qs ? `?${qs}` : ''}`;
  } catch {
    return null;
  }
}

function parseHashFragment(url: string): Record<string, string> {
  const hashIdx = url.indexOf('#');
  if (hashIdx < 0) return {};
  const fragment = url.slice(hashIdx + 1);
  const out: Record<string, string> = {};
  for (const part of fragment.split('&')) {
    const eq = part.indexOf('=');
    if (eq <= 0) continue;
    const key = decodeURIComponent(part.slice(0, eq));
    const val = decodeURIComponent(part.slice(eq + 1));
    out[key] = val;
  }
  return out;
}

async function ensureAndroidPermission(permission: Permission): Promise<boolean> {
  if (Platform.OS !== 'android') return true;
  const already = await PermissionsAndroid.check(permission);
  if (already) return true;
  const result = await PermissionsAndroid.request(permission);
  return result === PermissionsAndroid.RESULTS.GRANTED;
}

function SkillBridgeWebView() {
  const webViewRef = useRef<WebView<object>>(null);
  const [baseUrl, setBaseUrl] = useState(APP_URL);
  const [initialPath, setInitialPath] = useState<string>('');
  const [initialUrlResolved, setInitialUrlResolved] = useState(false);
  const [canGoBack, setCanGoBack] = useState(false);
  const [isInitialLoad, setIsInitialLoad] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [loadProgress, setLoadProgress] = useState(0);
  const [currentPath, setCurrentPath] = useState('/');
  const [currentSearch, setCurrentSearch] = useState('');
  const [role, setRole] = useState<AppRole>('guest');
  const [unreadCount, setUnreadCount] = useState(0);
  const [webHideBottomBar, setWebHideBottomBar] = useState(false);
  const [aiPanelOpen, setAiPanelOpen] = useState(false);
  const [resolvedTheme, setResolvedTheme] = useState<ResolvedTheme>('light');
  const [accentPrimary, setAccentPrimary] = useState(DEFAULT_BRAND_COLOR);
  const [accentTint, setAccentTint] = useState(DEFAULT_ACCENT_TINT);
  const [tabLabels, setTabLabels] = useState<Record<string, string>>({});
  const [isKeyboardVisible, setIsKeyboardVisible] = useState(false);
  const expoPushTokenRef = useRef<string | null>(null);

  const audioRecorder = useAudioRecorder({
    ...RecordingPresets.HIGH_QUALITY,
    isMeteringEnabled: true,
  });
  const isRecordingVoiceRef = useRef(false);
  const meteringTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const voiceAutoStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const activeHost = useMemo(() => {
    try {
      return new URL(baseUrl).host;
    } catch {
      return APP_HOST;
    }
  }, [baseUrl]);

  const dispatchWindowEvent = useCallback((eventName: string, detail: unknown) => {
    webViewRef.current?.injectJavaScript(
      `window.dispatchEvent(new CustomEvent(${JSON.stringify(eventName)}, { detail: ${JSON.stringify(detail)} })); true;`,
    );
  }, []);

  const navigateInWebView = useCallback(
    (path: string) => {
      if (!path.startsWith('/') || path.startsWith('//')) return;
      const targetUrl = `${baseUrl}${path}`;
      webViewRef.current?.injectJavaScript(`
        (function() {
          if (typeof window.__SB_NAVIGATE__ === 'function') {
            window.__SB_NAVIGATE__(${JSON.stringify(path)});
          } else {
            window.location.assign(${JSON.stringify(targetUrl)});
          }
        })();
        true;
      `);
    },
    [baseUrl],
  );

  // Kiểm tra deep link khởi động app (ví dụ link /reset-password?token=... từ email)
  useEffect(() => {
    let mounted = true;
    void Linking.getInitialURL()
      .then((url) => {
        if (!mounted || !url) return;
        const targetPath = resolveDeepLinkPath(url, activeHost);
        if (targetPath) {
          setInitialPath(targetPath);
        }
      })
      .finally(() => {
        if (mounted) setInitialUrlResolved(true);
      });
    return () => {
      mounted = false;
    };
  }, [activeHost]);

  // Lắng nghe deep link khi app đang mở ở nền
  useEffect(() => {
    const sub = Linking.addEventListener('url', ({ url }) => {
      const targetPath = resolveDeepLinkPath(url, activeHost);
      if (targetPath) {
        navigateInWebView(targetPath);
      }
    });
    return () => sub.remove();
  }, [activeHost, navigateInWebView]);

  // Đăng ký push notifications thật + điều hướng khi người dùng bấm vào thông báo
  useEffect(() => {
    let active = true;
    async function registerPush() {
      try {
        if (Platform.OS === 'android') {
          await Notifications.setNotificationChannelAsync('default', {
            name: 'DNTU SkillBridge',
            importance: Notifications.AndroidImportance.MAX,
            vibrationPattern: [0, 250, 250, 250],
            lightColor: '#ad222b',
          });
          await ensureAndroidPermission('android.permission.POST_NOTIFICATIONS' as Permission);
        }

        const existing = await Notifications.getPermissionsAsync();
        let finalStatus = existing.status;
        if (finalStatus !== 'granted') {
          const requested = await Notifications.requestPermissionsAsync();
          finalStatus = requested.status;
        }
        if (finalStatus !== 'granted') return;

        const extraProjectId = (
          Constants.expoConfig?.extra as { eas?: { projectId?: unknown } } | undefined
        )?.eas?.projectId;
        const rawProjectId =
          process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim() ||
          (typeof extraProjectId === 'string' ? extraProjectId.trim() : '');
        const tokenRes = await Notifications.getExpoPushTokenAsync(
          UUID_REGEX.test(rawProjectId) ? { projectId: rawProjectId } : undefined,
        );
        if (active && tokenRes?.data) {
          expoPushTokenRef.current = tokenRes.data;
          dispatchWindowEvent('sb:push-token', {
            token: tokenRes.data,
            platform: Platform.OS,
          });
        }
      } catch {
        // Bỏ qua khi chạy dev offline hoặc chưa cấu hình EAS projectId
      }
    }

    void registerPush();

    const responseSub = Notifications.addNotificationResponseReceivedListener((response) => {
      const data = response.notification.request.content.data as {
        actionUrl?: unknown;
        url?: unknown;
      };
      const target =
        typeof data?.actionUrl === 'string'
          ? data.actionUrl
          : typeof data?.url === 'string'
            ? data.url
            : null;
      if (target && target.startsWith('/')) {
        navigateInWebView(target);
      }
    });

    return () => {
      active = false;
      responseSub.remove();
    };
  }, [dispatchWindowEvent, navigateInWebView]);

  // Ẩn thanh bottom navbar khi mở bàn phím trên Android để không che form nhập liệu.
  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const showSub = Keyboard.addListener('keyboardDidShow', () => setIsKeyboardVisible(true));
    const hideSub = Keyboard.addListener('keyboardDidHide', () => setIsKeyboardVisible(false));
    return () => {
      showSub.remove();
      hideSub.remove();
    };
  }, []);

  // Bắt nút Back cứng trên Android để lùi trang web thay vì thoát app.
  useEffect(() => {
    if (Platform.OS !== 'android') return;

    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (canGoBack && webViewRef.current) {
        webViewRef.current.goBack();
        return true;
      }
      return false;
    });

    return () => subscription.remove();
  }, [canGoBack]);

  const stopVoiceTimers = useCallback(() => {
    if (meteringTimerRef.current) {
      clearInterval(meteringTimerRef.current);
      meteringTimerRef.current = null;
    }
    if (voiceAutoStopTimerRef.current) {
      clearTimeout(voiceAutoStopTimerRef.current);
      voiceAutoStopTimerRef.current = null;
    }
  }, []);

  const stopNativeVoiceRecording = useCallback(async () => {
    stopVoiceTimers();
    if (!isRecordingVoiceRef.current) return;
    isRecordingVoiceRef.current = false;

    try {
      await audioRecorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = audioRecorder.uri;
      if (!uri) {
        dispatchWindowEvent('sb:voice-event', { status: 'stopped' });
        return;
      }
      const recordedFile = new File(uri);
      const audioBase64 = await recordedFile.base64();
      try {
        recordedFile.delete();
      } catch {
        // Bỏ qua lỗi xóa file tạm cache
      }
      dispatchWindowEvent('sb:voice-event', {
        status: 'audio',
        audioBase64,
        mimeType: 'audio/mp4',
      });
    } catch {
      dispatchWindowEvent('sb:voice-event', {
        status: 'error',
        error: 'Không thể xử lý bản ghi âm. Vui lòng thử lại.',
      });
    }
  }, [audioRecorder, dispatchWindowEvent, stopVoiceTimers]);

  const startNativeVoiceRecording = useCallback(async () => {
    if (isRecordingVoiceRef.current) {
      await stopNativeVoiceRecording();
      return;
    }

    try {
      const androidGranted = await ensureAndroidPermission(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO);
      const audioPerm = await AudioModule.requestRecordingPermissionsAsync();
      if (!androidGranted || !audioPerm.granted) {
        dispatchWindowEvent('sb:voice-event', {
          status: 'error',
          error: 'Ứng dụng chưa được cấp quyền micro để nhập liệu bằng giọng nói.',
        });
        return;
      }

      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await audioRecorder.prepareToRecordAsync();
      audioRecorder.record();
      isRecordingVoiceRef.current = true;
      dispatchWindowEvent('sb:voice-event', { status: 'listening' });

      meteringTimerRef.current = setInterval(() => {
        if (!isRecordingVoiceRef.current) return;
        const st = audioRecorder.getStatus();
        const db = typeof st.metering === 'number' ? st.metering : -60;
        const normalized = Math.max(0, Math.min(1, (db + 60) / 60));
        dispatchWindowEvent('sb:voice-event', { status: 'metering', level: normalized });
      }, 120);

      voiceAutoStopTimerRef.current = setTimeout(() => {
        void stopNativeVoiceRecording();
      }, 20_000);
    } catch {
      isRecordingVoiceRef.current = false;
      stopVoiceTimers();
      dispatchWindowEvent('sb:voice-event', {
        status: 'error',
        error: 'Không thể khởi động micro trên thiết bị này.',
      });
    }
  }, [audioRecorder, dispatchWindowEvent, stopNativeVoiceRecording, stopVoiceTimers]);

  useEffect(() => {
    return () => {
      stopVoiceTimers();
      Speech.stop();
    };
  }, [stopVoiceTimers]);

  const handleNavigationStateChange = useCallback(
    (navState: WebViewNavigation) => {
      setCanGoBack(navState.canGoBack);
      const { pathname, search } = parseUrlInfo(navState.url, activeHost);
      setCurrentPath(pathname);
      setCurrentSearch(search);
      setRole((prev) => inferRoleFromPath(pathname, prev));
    },
    [activeHost],
  );

  const handleGoogleAuthStart = useCallback(
    async (isDntuOnly: boolean) => {
      try {
        const redirectUrl = Linking.createURL('auth/google');
        const authUrl = `${baseUrl}/auth/mobile-google?returnUrl=${encodeURIComponent(redirectUrl)}&dntuOnly=${isDntuOnly ? '1' : '0'}`;
        const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUrl);
        if (result.type === 'success' && result.url) {
          const params = parseHashFragment(result.url);
          if (params.credential) {
            dispatchWindowEvent('sb:google-auth-result', { credential: params.credential });
            return;
          }
          dispatchWindowEvent('sb:google-auth-result', {
            error: params.error || 'cancelled',
          });
          return;
        }
        dispatchWindowEvent('sb:google-auth-result', { error: 'cancelled' });
      } catch {
        dispatchWindowEvent('sb:google-auth-result', {
          error: 'Không thể mở cửa sổ đăng nhập Google trên thiết bị.',
        });
      }
    },
    [baseUrl, dispatchWindowEvent],
  );

  const handleDownloadFile = useCallback(
    async (fileName?: string, mimeType?: string, base64?: string) => {
      if (!base64) return;
      try {
        const cleanName = (fileName || `skillbridge-export-${Date.now()}.csv`)
          .replace(/[^a-zA-Z0-9._-]/g, '_')
          .slice(0, 100);
        const target = new File(Paths.cache, cleanName);
        target.create({ overwrite: true });
        await target.write(base64, { encoding: 'base64' });
        if (await Sharing.isAvailableAsync()) {
          await Sharing.shareAsync(target.uri, {
            mimeType: mimeType || 'application/octet-stream',
            dialogTitle: cleanName,
          });
        }
      } catch {
        // Bỏ qua lỗi lưu/chia sẻ tệp
      }
    },
    [],
  );

  const handleWebMessage = useCallback(
    (event: WebViewMessageEvent) => {
      try {
        const data = JSON.parse(event.nativeEvent.data) as WebBridgeMessage;
        switch (data.type) {
          case 'SB_STATE':
            if (data.role) setRole(data.role);
            if (typeof data.unreadCount === 'number') setUnreadCount(data.unreadCount);
            if (typeof data.hideBottomBar === 'boolean') setWebHideBottomBar(data.hideBottomBar);
            if (typeof data.pathname === 'string' && data.pathname.startsWith('/')) {
              setCurrentPath(data.pathname);
            }
            if (data.resolvedTheme === 'dark' || data.resolvedTheme === 'light') {
              setResolvedTheme(data.resolvedTheme);
            }
            if (typeof data.accentPrimary === 'string' && data.accentPrimary.startsWith('#')) {
              setAccentPrimary(data.accentPrimary);
            }
            if (typeof data.accentTint === 'string' && data.accentTint.length > 0) {
              setAccentTint(data.accentTint);
            }
            if (data.tabLabels && typeof data.tabLabels === 'object') {
              setTabLabels(data.tabLabels);
            }
            break;

          case 'SB_THEME':
            if (data.resolvedTheme === 'dark' || data.resolvedTheme === 'light') {
              setResolvedTheme(data.resolvedTheme);
            }
            if (typeof data.accentPrimary === 'string' && data.accentPrimary.startsWith('#')) {
              setAccentPrimary(data.accentPrimary);
            }
            if (typeof data.accentTint === 'string' && data.accentTint.length > 0) {
              setAccentTint(data.accentTint);
            }
            break;

          case 'SB_AI_PANEL':
            if (typeof data.isOpen === 'boolean') {
              setAiPanelOpen(data.isOpen);
            }
            break;

          case 'SB_GOOGLE_AUTH_START':
            void handleGoogleAuthStart(Boolean(data.isDntuOnly));
            break;

          case 'SB_DOWNLOAD_FILE':
            void handleDownloadFile(data.fileName, data.mimeType, data.base64);
            break;

          case 'SB_VOICE_START':
            void startNativeVoiceRecording();
            break;

          case 'SB_VOICE_STOP':
            void stopNativeVoiceRecording();
            break;

          case 'SB_TTS_SPEAK':
            if (typeof data.text === 'string' && data.text.trim().length > 0) {
              Speech.stop();
              Speech.speak(data.text, {
                language: data.lang || 'vi-VN',
                rate: typeof data.rate === 'number' ? data.rate : 1.0,
                onStart: () => dispatchWindowEvent('sb:tts-event', { status: 'started' }),
                onDone: () => dispatchWindowEvent('sb:tts-event', { status: 'done' }),
                onStopped: () => dispatchWindowEvent('sb:tts-event', { status: 'done' }),
                onError: () => dispatchWindowEvent('sb:tts-event', { status: 'error' }),
              });
            }
            break;

          case 'SB_TTS_STOP':
            Speech.stop();
            dispatchWindowEvent('sb:tts-event', { status: 'done' });
            break;

          case 'SB_REQUEST_PUSH_TOKEN':
            if (expoPushTokenRef.current) {
              dispatchWindowEvent('sb:push-token', {
                token: expoPushTokenRef.current,
                platform: Platform.OS,
              });
            }
            break;
        }
      } catch {
        // Bỏ qua message không phải JSON của bridge
      }
    },
    [
      dispatchWindowEvent,
      handleDownloadFile,
      handleGoogleAuthStart,
      startNativeVoiceRecording,
      stopNativeVoiceRecording,
    ],
  );

  const handleShouldStartLoadWithRequest = useCallback(
    (request: ShouldStartLoadRequest) => {
      const { url, isTopFrame } = request;

      if (url.startsWith('about:') || url.startsWith('blob:')) {
        return true;
      }

      if (url.startsWith('file:') || url.startsWith('javascript:') || url.startsWith('data:')) {
        return false;
      }

      try {
        const parsed = new URL(url);
        const isAllowedHttpScheme =
          parsed.protocol === 'https:' || (__DEV__ && parsed.protocol === 'http:');

        // Giữ iframe nhúng bên thứ 3 (như Google Identity / reCAPTCHA / YouTube embed) bên trong WebView
        if (isTopFrame === false) {
          return isAllowedHttpScheme;
        }

        if (isAllowedHttpScheme && (parsed.host === activeHost || parsed.host === APP_HOST)) {
          return true;
        }

        if (isAllowedHttpScheme) {
          void WebBrowser.openBrowserAsync(url);
          return false;
        }

        if (parsed.protocol === 'mailto:' || parsed.protocol === 'tel:') {
          void Linking.openURL(url);
          return false;
        }

        return false;
      } catch {
        return false;
      }
    },
    [activeHost],
  );

  const tabs = useMemo<NavTab[]>(() => {
    const baseTabs = ROLE_TABS[role] ?? ROLE_TABS.guest;
    return baseTabs.map((tab) => ({
      ...tab,
      label: tabLabels[tab.key] || tab.label,
      badge: tab.key.endsWith('messages') && unreadCount > 0 ? unreadCount : undefined,
    }));
  }, [role, tabLabels, unreadCount]);

  const activeTabKey = useMemo(() => {
    const matched = tabs.find((tab) => isTabActive(tab, currentPath));
    return matched?.key ?? '';
  }, [tabs, currentPath]);

  // Tự ẩn bottom bar khi đang mở khung hội thoại chat chi tiết (?c=...), Trợ lý AI hoặc mở bàn phím
  const isInChatThread =
    currentPath.endsWith('/messages') && currentSearch.includes('c=');
  const shouldShowBottomBar =
    !isKeyboardVisible && !webHideBottomBar && !aiPanelOpen && !isInChatThread;

  const handleTabPress = useCallback(
    (tab: NavTab) => {
      if (hasError) {
        setHasError(false);
        setIsInitialLoad(true);
        webViewRef.current?.reload();
        return;
      }

      if (currentPath === tab.path) {
        webViewRef.current?.injectJavaScript(
          'window.scrollTo({ top: 0, behavior: "smooth" }); true;',
        );
        return;
      }

      navigateInWebView(tab.path);
    },
    [currentPath, hasError, navigateInWebView],
  );

  const handleRetry = useCallback(() => {
    setHasError(false);
    setIsInitialLoad(true);
    webViewRef.current?.reload();
  }, []);

  const handleSwitchToCloud = useCallback(() => {
    setBaseUrl(DEFAULT_APP_URL);
    setInitialPath('');
    setHasError(false);
    setIsInitialLoad(true);
  }, []);

  const isDark = resolvedTheme === 'dark';
  const surfaceBg = isDark ? '#0f172a' : '#ffffff';
  const borderColor = isDark ? '#1e293b' : '#e2e8f0';
  const inactiveColor = isDark ? '#94a3b8' : '#64748b';
  const titleColor = isDark ? '#f8fafc' : '#111827';
  const bodyColor = isDark ? '#cbd5e1' : '#6b7280';

  const sourceUri = useMemo(() => `${baseUrl}${initialPath}`, [baseUrl, initialPath]);

  return (
    <View style={[styles.root, { backgroundColor: surfaceBg }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />

      <SafeAreaView style={[styles.webArea, { backgroundColor: surfaceBg }]} edges={['top', 'left', 'right']}>
        {loadProgress > 0 && loadProgress < 1 && !hasError && (
          <View style={[styles.progressTrack, { backgroundColor: isDark ? '#1e293b' : '#f3f4f6' }]}>
            <View
              style={[
                styles.progressFill,
                { backgroundColor: accentPrimary, width: `${Math.round(loadProgress * 100)}%` },
              ]}
            />
          </View>
        )}

        {hasError ? (
          <View style={styles.errorContainer}>
            <Text style={[styles.errorTitle, { color: titleColor }]}>Không thể kết nối máy chủ</Text>
            <Text style={[styles.errorMessage, { color: bodyColor }]}>
              {__DEV__ && baseUrl !== DEFAULT_APP_URL
                ? `Không thể truy cập máy chủ phát triển ${baseUrl}. Hãy kiểm tra điện thoại đang dùng chung Wi-Fi với máy tính (hoặc chuyển sang bản Cloud).`
                : 'Không thể kết nối tới máy chủ DNTU SkillBridge. Vui lòng kiểm tra kết nối mạng (Wi-Fi / 4G) và thử lại.'}
            </Text>
            <Pressable style={[styles.retryButton, { backgroundColor: accentPrimary }]} onPress={handleRetry}>
              <Text style={styles.retryButtonText}>Thử lại</Text>
            </Pressable>
            {__DEV__ && baseUrl !== DEFAULT_APP_URL ? (
              <Pressable style={styles.secondaryButton} onPress={handleSwitchToCloud}>
                <Text style={styles.secondaryButtonText}>Mở bản Cloud (Vercel)</Text>
              </Pressable>
            ) : null}
          </View>
        ) : initialUrlResolved ? (
          <WebView<object>
            ref={webViewRef}
            source={{ uri: sourceUri }}
            style={[styles.webview, { backgroundColor: surfaceBg }]}
            applicationNameForUserAgent="SkillBridgeMobile/1.0"
            originWhitelist={__DEV__ ? ['https://*', 'http://*'] : ['https://*']}
            mixedContentMode={__DEV__ ? 'compatibility' : 'never'}
            javaScriptEnabled
            domStorageEnabled
            sharedCookiesEnabled
            thirdPartyCookiesEnabled
            allowFileAccess={false}
            allowFileAccessFromFileURLs={false}
            allowUniversalAccessFromFileURLs={false}
            allowsBackForwardNavigationGestures
            pullToRefreshEnabled
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            mediaCapturePermissionGrantType="grantIfSameHostElsePrompt"
            setSupportMultipleWindows
            onOpenWindow={({ nativeEvent }) => {
              const targetUrl = nativeEvent?.targetUrl;
              if (!targetUrl) return;
              try {
                const parsed = new URL(targetUrl);
                if (parsed.protocol === 'https:' || (__DEV__ && parsed.protocol === 'http:')) {
                  void WebBrowser.openBrowserAsync(targetUrl);
                }
              } catch {
                // Bỏ qua URL popup không hợp lệ
              }
            }}
            injectedJavaScriptBeforeContentLoaded={BEFORE_LOAD_MOBILE_BRIDGE_JS}
            injectedJavaScript={MOBILE_TOUCH_POLISH_JS}
            onMessage={handleWebMessage}
            onLoadProgress={({ nativeEvent }) => setLoadProgress(nativeEvent.progress)}
            onNavigationStateChange={handleNavigationStateChange}
            onShouldStartLoadWithRequest={handleShouldStartLoadWithRequest}
            onLoadEnd={() => {
              setIsInitialLoad(false);
              setLoadProgress(1);
            }}
            onError={() => {
              setIsInitialLoad(false);
              setHasError(true);
            }}
            onHttpError={({ nativeEvent }) => {
              if (nativeEvent.statusCode < 500) return;
              try {
                const parsed = new URL(nativeEvent.url);
                if (
                  (parsed.host === activeHost || parsed.host === APP_HOST) &&
                  !parsed.pathname.startsWith('/api/')
                ) {
                  setIsInitialLoad(false);
                  setHasError(true);
                }
              } catch {
                // Bỏ qua lỗi URL phụ
              }
            }}
            onRenderProcessGone={() => webViewRef.current?.reload()}
            onContentProcessDidTerminate={() => webViewRef.current?.reload()}
          />
        ) : null}

        {isInitialLoad && !hasError && (
          <View style={[styles.loadingOverlay, { backgroundColor: surfaceBg }]} pointerEvents="none">
            <Image
              source={require('./assets/splash-icon.png')}
              style={styles.splashImage}
              resizeMode="contain"
            />
            <ActivityIndicator size="large" color={accentPrimary} />
            <Text style={[styles.loadingText, { color: bodyColor }]}>Đang tải DNTU SkillBridge...</Text>
          </View>
        )}
      </SafeAreaView>

      {shouldShowBottomBar && (
        <SafeAreaView
          style={[styles.bottomBarSafe, { backgroundColor: surfaceBg, borderTopColor: borderColor }]}
          edges={['bottom', 'left', 'right']}
        >
          <View style={styles.bottomBar}>
            {tabs.map((tab) => {
              const isActive = activeTabKey === tab.key;
              return (
                <Pressable
                  key={tab.key}
                  style={({ pressed }) => [styles.tabItem, pressed && styles.tabItemPressed]}
                  onPress={() => handleTabPress(tab)}
                  accessibilityRole="tab"
                  accessibilityState={{ selected: isActive }}
                >
                  <View
                    style={[
                      styles.tabPill,
                      isActive && { backgroundColor: accentTint },
                    ]}
                  >
                    <Ionicons
                      name={isActive ? tab.activeIcon : tab.inactiveIcon}
                      size={20}
                      color={isActive ? accentPrimary : inactiveColor}
                    />
                    {tab.badge && tab.badge > 0 ? (
                      <View
                        style={[
                          styles.badge,
                          { backgroundColor: accentPrimary, borderColor: surfaceBg },
                        ]}
                      >
                        <Text style={styles.badgeText}>
                          {tab.badge > 99 ? '99+' : String(tab.badge)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  <Text
                    style={[
                      styles.tabLabel,
                      { color: isActive ? accentPrimary : inactiveColor },
                      isActive && styles.tabLabelActive,
                    ]}
                    numberOfLines={1}
                  >
                    {tab.label}
                  </Text>
                </Pressable>
              );
            })}
          </View>
        </SafeAreaView>
      )}
    </View>
  );
}

export default function App() {
  return (
    <SafeAreaProvider>
      <SkillBridgeWebView />
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  webArea: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  webview: {
    flex: 1,
    backgroundColor: '#ffffff',
  },
  progressTrack: {
    height: 2.5,
    width: '100%',
    backgroundColor: '#f3f4f6',
  },
  progressFill: {
    height: '100%',
    backgroundColor: DEFAULT_BRAND_COLOR,
  },
  loadingOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    gap: 14,
  },
  splashImage: {
    width: '88%',
    maxWidth: 380,
    height: 360,
  },
  loadingText: {
    fontSize: 14,
    color: '#4b5563',
    fontWeight: '500',
  },
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 28,
    gap: 12,
  },
  errorTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111827',
  },
  errorMessage: {
    fontSize: 14,
    color: '#6b7280',
    textAlign: 'center',
    lineHeight: 20,
  },
  retryButton: {
    marginTop: 8,
    backgroundColor: DEFAULT_BRAND_COLOR,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 10,
  },
  retryButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
  secondaryButton: {
    marginTop: 4,
    backgroundColor: '#f8fafc',
    borderWidth: 1,
    borderColor: '#cbd5e1',
    paddingHorizontal: 20,
    paddingVertical: 11,
    borderRadius: 10,
  },
  secondaryButtonText: {
    color: '#334155',
    fontSize: 13.5,
    fontWeight: '600',
  },
  bottomBarSafe: {
    backgroundColor: '#ffffff',
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: '#e2e8f0',
    elevation: 12,
    shadowColor: '#0f172a',
    shadowOffset: { width: 0, height: -3 },
    shadowOpacity: 0.06,
    shadowRadius: 10,
  },
  bottomBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    paddingTop: 6,
    paddingBottom: 5,
    paddingHorizontal: 4,
  },
  tabItem: {
    flex: 1,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingVertical: 2,
  },
  tabItemPressed: {
    opacity: 0.72,
  },
  tabPill: {
    position: 'relative',
    paddingHorizontal: 14,
    paddingVertical: 4,
    borderRadius: 14,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: 4,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: DEFAULT_BRAND_COLOR,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
    borderWidth: 1.5,
    borderColor: '#ffffff',
  },
  badgeText: {
    color: '#ffffff',
    fontSize: 9.5,
    fontWeight: '800',
  },
  tabLabel: {
    fontSize: 10.5,
    fontWeight: '500',
    color: '#64748b',
  },
  tabLabelActive: {
    fontWeight: '700',
  },
});
