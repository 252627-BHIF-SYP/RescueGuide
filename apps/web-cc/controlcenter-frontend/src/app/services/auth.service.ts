import { Injectable, Injector, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Router } from '@angular/router';
import { Observable, tap } from 'rxjs';
import { environment } from '../../environments/environment';
import { SignalingService } from './signaling.service';
import { AlarmService } from './alarm.service';
import { CallContextService } from './call-context.service';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly STORAGE_KEY = 'user_name';
  private apiUrl = environment.apiUrl + '/auth';
  private signaling = inject(SignalingService);
  private injector = inject(Injector);
  private readonly authenticated = signal<boolean>(!!localStorage.getItem('token'));

  readonly isAuthenticated = this.authenticated.asReadonly();
  userName = signal<string | null>(localStorage.getItem(this.STORAGE_KEY));

  constructor(private http: HttpClient, private router: Router) {}

  login(name: string, password: string): Observable<any> {
    return this.http.post(`${this.apiUrl}/login`, { name, password }).pipe(
      tap((res: any) => {
        localStorage.setItem('token', res.token);
        this.authenticated.set(true);
        // Username aus JWT extrahieren
        const payload = JSON.parse(atob(res.token.split('.')[1]));
        const username = payload['unique_name'] || payload['name'] || name;
        localStorage.setItem(this.STORAGE_KEY, username);
        this.userName.set(username);
      })
    );
  }

  register(name: string, password: string): Observable<any> {
    return this.http.post(`${this.apiUrl}/register`, { name, password });
  }

  logout(redirect = true) {
    localStorage.removeItem('token');
    localStorage.removeItem(this.STORAGE_KEY);
    this.authenticated.set(false);
    this.userName.set(null);
    this.signaling.disconnect();
    this.injector.get(AlarmService).clearAlarm();
    const callContext = this.injector.get(CallContextService);
    callContext.clearPendingOffer();
    callContext.clearEarlyCandidates();
    if (redirect) {
      this.router.navigate(['/login']);
    }
  }

  isLoggedIn(): boolean {
    return this.authenticated();
  }
}
