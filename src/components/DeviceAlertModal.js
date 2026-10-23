import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Animated,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import LinearGradient from 'react-native-linear-gradient';
import Ionicons from 'react-native-vector-icons/Ionicons';
import colors from '../theme/colors';

// App root (App.tsx) me ek baar <DeviceAlertHost /> mount hota hai. Helpers (jaise
// deviceIdentity.js) kahin se bhi showDeviceAlert() call karke ye modal khol sakte hain.
//
// showDeviceAlert({
//   icon: 'phone-portrait-outline', tone: 'primary' | 'success',
//   title, message,
//   buttons: [{ text, onPress, variant: 'primary' | 'secondary' }],
// })

let hostShow = null;
const queue = [];

export const showDeviceAlert = (config) => {
  if (hostShow) {
    hostShow(config);
    return;
  }
  // Host mount nahi hua (jaise app start ke turant baad): system Alert fallback
  Alert.alert(
    config.title,
    config.message,
    (config.buttons || [{ text: 'OK' }]).map(({ text, onPress }) => ({ text, onPress })),
    { cancelable: false },
  );
};

const ICON_GRADIENT = {
  primary: ['#9ab1fa', colors.primary],
  success: ['#6EE7B7', colors.success],
};

export const DeviceAlertHost = () => {
  const [current, setCurrent] = useState(null);
  const [visible, setVisible] = useState(false);
  const anim = useRef(new Animated.Value(0)).current;
  const busy = useRef(false);

  useEffect(() => {
    hostShow = (config) => {
      if (busy.current) {
        queue.push(config);
        return;
      }
      busy.current = true;
      setCurrent(config);
      setVisible(true);
    };
    return () => {
      hostShow = null;
    };
  }, []);

  useEffect(() => {
    if (!visible) return;
    anim.setValue(0);
    Animated.spring(anim, {
      toValue: 1,
      friction: 7,
      tension: 80,
      useNativeDriver: true,
    }).start();
  }, [visible, anim]);

  const handlePress = (onPress) => {
    if (!visible) return;
    Animated.timing(anim, { toValue: 0, duration: 150, useNativeDriver: true }).start(() => {
      setVisible(false);
      // Modal poori tarah band hone ke baad callback + agla alert (iOS par do modal
      // ek saath present nahi ho sakte)
      setTimeout(() => {
        busy.current = false;
        setCurrent(null);
        onPress?.();
        const next = queue.shift();
        if (next) hostShow?.(next);
      }, 250);
    });
  };

  if (!current) return null;

  const tone = current.tone || 'primary';
  const buttons = current.buttons?.length ? current.buttons : [{ text: 'OK', variant: 'primary' }];
  const scale = anim.interpolate({ inputRange: [0, 1], outputRange: [0.9, 1] });

  return (
    <Modal
      transparent
      statusBarTranslucent
      animationType="none"
      visible={visible}
      // Android back button: alert band nahi hota, user ko choose karna hai
      onRequestClose={() => {}}
    >
      <Animated.View style={[styles.overlay, { opacity: anim }]}>
        <Animated.View style={[styles.card, { transform: [{ scale }] }]}>
          <LinearGradient
            colors={ICON_GRADIENT[tone] || ICON_GRADIENT.primary}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.iconCircle}
          >
            <Ionicons name={current.icon || 'phone-portrait-outline'} size={30} color="#fff" />
          </LinearGradient>

          <Text style={styles.title}>{current.title}</Text>
          {!!current.message && <Text style={styles.message}>{current.message}</Text>}

          <View style={styles.buttons}>
            {buttons.map((btn, index) => {
              const primary = (btn.variant || (index === 0 ? 'primary' : 'secondary')) === 'primary';
              return (
                <Pressable
                  key={btn.text}
                  onPress={() => handlePress(btn.onPress)}
                  style={({ pressed }) => [styles.buttonWrap, pressed && styles.pressed]}
                >
                  {primary ? (
                    <LinearGradient
                      colors={[colors.primary, '#5B7CFA']}
                      start={{ x: 0, y: 0 }}
                      end={{ x: 1, y: 0 }}
                      style={styles.button}
                    >
                      <Text style={[styles.buttonText, styles.primaryText]}>{btn.text}</Text>
                    </LinearGradient>
                  ) : (
                    <View style={[styles.button, styles.secondary]}>
                      <Text style={[styles.buttonText, styles.secondaryText]}>{btn.text}</Text>
                    </View>
                  )}
                </Pressable>
              );
            })}
          </View>
        </Animated.View>
      </Animated.View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(15, 23, 42, 0.55)',
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: colors.card,
    borderRadius: 28,
    paddingTop: 28,
    paddingHorizontal: 22,
    paddingBottom: 22,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 12,
  },
  iconCircle: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
    color: colors.text,
    textAlign: 'center',
  },
  message: {
    fontSize: 15,
    lineHeight: 22,
    color: colors.muted,
    textAlign: 'center',
    marginTop: 10,
  },
  buttons: {
    width: '100%',
    marginTop: 24,
    gap: 10,
  },
  buttonWrap: {
    borderRadius: 26,
    overflow: 'hidden',
  },
  pressed: {
    opacity: 0.85,
    transform: [{ scale: 0.98 }],
  },
  button: {
    height: 52,
    borderRadius: 26,
    justifyContent: 'center',
    alignItems: 'center',
  },
  secondary: {
    backgroundColor: '#EEF2FF',
  },
  buttonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  primaryText: {
    color: '#fff',
  },
  secondaryText: {
    color: colors.text,
  },
});

export default DeviceAlertHost;
