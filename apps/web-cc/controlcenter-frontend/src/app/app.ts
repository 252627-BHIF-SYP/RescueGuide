import { Component, inject, signal } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { AlarmNotificationComponent } from './alarm-notification/alarm-notification';
import { AuthService } from './services/auth.service';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, AlarmNotificationComponent],
  templateUrl: './app.html',
  styleUrl: './app.scss'
})
export class App {
  protected readonly auth = inject(AuthService);
  protected readonly title = signal('controlcenter-frontend');
}
