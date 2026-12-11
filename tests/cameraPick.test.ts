import { describe, expect, it } from 'vitest';
import { isVirtualCamera, nextCamera, pickCamera } from '../src/core/cameraPick';

// Bu bilgisayarda görülen gerçek kamera adları.
const phone = { deviceId: 'p', label: 'Android Phone (Windows Virtual Camera)' };
const winVirtual = { deviceId: 'v', label: 'Windows Virtual Camera Device' };
const laptop = { deviceId: 'l', label: 'Integrated USB2.0 Camera (0a1b:2c3d)' };
const usb = { deviceId: 'u', label: 'Logitech HD Webcam C920' };

describe('kamera seçimi', () => {
  it('telefon ve Windows sanal kamerasını sanal sayar, laptop kamerasını saymaz', () => {
    expect(isVirtualCamera(phone.label)).toBe(true);
    expect(isVirtualCamera(winVirtual.label)).toBe(true);
    expect(isVirtualCamera(laptop.label)).toBe(false);
    expect(isVirtualCamera(usb.label)).toBe(false);
  });

  it('telefon listede önce gelse de laptop kamerasını seçer', () => {
    expect(pickCamera([phone, winVirtual, laptop], null)).toBe(laptop);
  });

  it('kullanıcının seçtiği kamera takılıysa onu seçer (sanal olsa bile)', () => {
    expect(pickCamera([phone, laptop], 'p')).toBe(phone);
  });

  it('kaydedilen kamera artık yoksa gerçek kameraya döner', () => {
    expect(pickCamera([phone, laptop], 'eski')).toBe(laptop);
  });

  it('yalnız sanal kamera varsa onu kullanır; hiç yoksa null', () => {
    expect(pickCamera([phone], null)).toBe(phone);
    expect(pickCamera([], null)).toBeNull();
  });

  it('C tuşu kameralar arasında döngüyle geçer', () => {
    const list = [phone, laptop, usb];
    expect(nextCamera(list, 'p')).toBe(laptop);
    expect(nextCamera(list, 'u')).toBe(phone);
    expect(nextCamera(list, null)).toBe(phone);
  });
});
