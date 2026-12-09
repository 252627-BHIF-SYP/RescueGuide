import { TestBed } from '@angular/core/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { AlarmData, AlarmService } from './alarm.service';
import { SignalingService } from './signaling.service';

describe('AlarmService', () => {
  let service: AlarmService;
  let handlers: Record<string, (data: any) => void>;

  beforeEach(() => {
    handlers = {};
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        {
          provide: SignalingService,
          useValue: {
            on: (event: string, cb: (data: any) => void) => {
              handlers[event] = cb;
            },
            off: () => {},
            emit: () => {},
            connect: () => {},
            disconnect: () => {},
          },
        },
      ],
    });
    service = TestBed.inject(AlarmService);
  });

  it('should replace raw technical caller IDs like mobile-sim-8418 with Ersthelfer (App) while preserving alarm.id', () => {
    let latest: AlarmData | null = null;
    const sub = service.alarmStream$.subscribe((val) => (latest = val));

    handlers['call-request']({
      from: 'mobile-sim-8418',
      metadata: {
        type: 'emergency',
        location: { address: 'Brandmairstraße 42, 4642 Sattledt', latitude: 48.06828, longitude: 14.06928 },
      },
    });

    expect(latest).toBeTruthy();
    expect(latest!.id).toBe('mobile-sim-8418');
    expect(latest!.caller).toBe('Ersthelfer (App)');
    expect(latest!.type).toBe('Notfall (App)');

    handlers['call-request']({
      from: 'socket-abcdef123456',
      metadata: {
        callerName: 'Maria Huber',
        type: 'Brand',
        location: { address: 'Hauptplatz 1' },
      },
    });

    expect(latest!.id).toBe('socket-abcdef123456');
    expect(latest!.caller).toBe('Maria Huber');
    expect(latest!.type).toBe('Brand');

    sub.unsubscribe();
  });
});
