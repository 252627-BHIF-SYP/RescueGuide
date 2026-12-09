import { TestBed, ComponentFixture } from '@angular/core/testing';
import { provideZonelessChangeDetection, signal, WritableSignal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { SidebarNavComponent } from './sidebar-nav.component';
import { AuthService } from '../services/auth.service';
import { EmergencyService } from '../services/emergency.service';

describe('SidebarNavComponent', () => {
  let component: SidebarNavComponent;
  let fixture: ComponentFixture<SidebarNavComponent>;
  let isActiveSignal: WritableSignal<boolean>;
  let logoutSpy: jasmine.Spy;

  beforeEach(async () => {
    isActiveSignal = signal(false);
    logoutSpy = jasmine.createSpy('logout');

    await TestBed.configureTestingModule({
      imports: [SidebarNavComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        {
          provide: AuthService,
          useValue: {
            userName: signal('Disponent'),
            logout: logoutSpy,
          },
        },
        {
          provide: EmergencyService,
          useValue: {
            isActive: isActiveSignal,
          },
        },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(SidebarNavComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  it('should block logout while an emergency is active (F22)', () => {
    isActiveSignal.set(true);
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    const logoutBtn = el.querySelector('.logout-btn') as HTMLButtonElement;
    const hint = el.querySelector('#logout-blocked-hint') as HTMLElement;

    expect(logoutBtn.disabled).toBeTrue();
    expect(hint).toBeTruthy();
    expect(hint.textContent).toContain('Aktiven Notruf zuerst abschließen');

    component.logout();
    expect(logoutSpy).not.toHaveBeenCalled();
  });

  it('should invoke auth.logout() once when no emergency is active (F22, F56)', () => {
    isActiveSignal.set(false);
    fixture.detectChanges();

    const logoutBtn = (fixture.nativeElement as HTMLElement).querySelector('.logout-btn') as HTMLButtonElement;
    expect(logoutBtn.disabled).toBeFalse();

    logoutBtn.click();
    expect(logoutSpy).toHaveBeenCalledTimes(1);
  });
});
