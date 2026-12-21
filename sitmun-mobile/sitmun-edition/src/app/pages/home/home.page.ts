import {
  Component,
  OnInit,
  OnDestroy,
  ChangeDetectionStrategy,
} from "@angular/core";
import { FormBuilder, FormGroup, Validators } from "@angular/forms";
import { Router } from "@angular/router";

import { AlertController, Platform } from "@ionic/angular";

import { App } from "@capacitor/app";

import { DatabaseService } from "@app/services/database.service";
import {
  instanceHost,
  instanceUrlError,
} from "@app/services/instance-url.util";
import { LanguageService } from "@app/services/language.service";
import { LoginService, TooManyLoginAttemptsError } from "@app/services/login.service";
import { NetworkService } from "@app/services/network.service";

const LABELS: Record<string, string> = {
  title: "exit.title",
  message: "exit.message",
  exit: "exit.exit",
  continue: "exit.continue",
};

@Component({
  selector: "app-home",
  templateUrl: "home.page.html",
  styleUrls: ["home.page.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class HomePage implements OnInit, OnDestroy {
  private subscriptionBack: any = null;
  messages_: any = {};
  selectedLanguage: string | null = null;
  languageOptions: any[] = [];
  networkConnected = true;
  loginForm: FormGroup;
  loginusers: any[] = [];
  offline: { instances: any[]; users: any[] } = {
    instances: [],
    users: [],
  };
  loginError = false;
  errorMsgKey = "";
  dbinit = false;
  loggingIn = false;
  isModalOpen = false;
  instanceDB: string = "";
  instanceDraft = "";
  instanceErrorKey = "";

  constructor(
    private platform: Platform,
    private router: Router,
    private alertController: AlertController,
    private languageService: LanguageService,
    private loginService: LoginService,
    private databaseService: DatabaseService,
    private formBuilder: FormBuilder,
    private networkService: NetworkService,
  ) {
    this.loginForm = this.formBuilder.group({
      instance: ["", Validators.required],
      user: ["", null],
      password: ["", null],
    });
  }

  async ionViewWillEnter() {
    this.selectedLanguage = this.languageService.getLanguage();
    this.languageOptions = this.languageService.getLanguageOptions();
    this.loginService.logout();
    this.instanceDB = this.loginForm.value.instance;
    this.loginForm.reset();
    this.loginForm.patchValue({
      instance: this.instanceDB,
    });
    if (this.dbinit) {
      this.updateNetworkStatus(await this.networkService.getStatus());
      this.networkService.addListener(this.updateNetworkStatus.bind(this));
    }
  }

  ionViewDidEnter() {
    this.subscriptionBack = this.platform.backButton.subscribeWithPriority(
      -1,
      (_evt) => {
        this.showExitMessage();
      },
    );
  }

  ionViewDidLeave() {
    if (this.subscriptionBack) {
      this.subscriptionBack.unsubscribe();
      this.subscriptionBack = null;
    }
  }

  ngOnInit() {
    this._loadLang();
    this.languageService.subscribeLang(this._loadLang);
    this.platform.ready().then(() => {
      this.initialice();
    });
  }

  async initialice() {
    if (!this.dbinit) {
      await this.databaseService.initPublicDatabase();
      this.dbinit = true;
    }
    const instances = await this.databaseService.getInstances();
    if (instances.length > 0) {
      this.instanceDB = instances[0].instance;
      this.loginForm.patchValue({
        instance: this.instanceDB,
      });
    }
    this.updateNetworkStatus(await this.networkService.getStatus());
    this.networkService.addListener(this.updateNetworkStatus.bind(this));
  }

  ngOnDestroy(): void {
    this.languageService.unsubscribeLang();
  }

  async access() {
    if (this.loggingIn) {
      return;
    }
    this.loginForm.get("instance")?.markAsTouched();
    if (!this.loginForm.valid) {
      this.errorMsgKey = "home.instanceRequired";
      this.loginError = true;
      return;
    }
    const formValue = this.loginForm.value;
    this.loggingIn = true;
    try {
      if (!this.networkConnected) {
        await this.login(formValue);
        return;
      }
      const instanceError = instanceUrlError(this.instanceDB);
      if (instanceError) {
        this.errorMsgKey = instanceError;
        this.loginError = true;
        return;
      }
      let limited = false;
      const resp = await this.loginService
        .login(formValue.user, formValue.password)
        .catch((error) => {
          console.error("Login error:", error);
          limited = error instanceof TooManyLoginAttemptsError;
          return null;
        });
      if (resp) {
        await this.login(formValue);
      } else {
        this.errorMsgKey = limited ? "home.tooManyAttempts" : "home.loginError";
        this.loginError = true;
      }
    } finally {
      this.loggingIn = false;
    }
  }

  async login(formValue: any) {
    this.loginError = false;
    await this.databaseService.insertUserLogin(formValue.user);
    await this.databaseService.initUserDatabase(formValue.user);
    this.nextPage();
  }

  nextPage() {
    this.router.navigate(["applist"]);
  }

  async showExitMessage() {
    const alert = await this.alertController.create({
      header: this.messages_.title,
      message: this.messages_.message,
      buttons: [
        {
          text: this.messages_.exit,
          cssClass: "secondary",
          handler: () => {
            App.exitApp();
          },
        },
        {
          text: this.messages_.continue,
          cssClass: "secondary",
        },
      ],
    });
    await alert.present();
  }

  private _loadLang = () => {
    this.messages_ = this.languageService.loadLang(LABELS);
  };

  setLanguage(langCode: string) {
    this.selectedLanguage = langCode;
    this.languageService.setLanguage(langCode);
  }

  updateNetworkStatus(connected: boolean) {
    console.log("Network status updated:", connected);
    this.networkConnected = connected;
    if (!connected) {
      this.getCachedUsers();
    }
  }

  async getCachedUsers() {
    console.log("Network disconnected, fetching cached users");
    this.loginusers = await this.databaseService.getLoginUsers();
    this.refreshOfflineUsers();
  }

  refreshOfflineUsers() {
    this.offline.users = this.loginusers.map((u) => u.name);
  }

  get instanceHost(): string {
    return instanceHost(this.instanceDB);
  }

  openInstance() {
    this.instanceDraft = this.instanceDB;
    this.instanceErrorKey = "";
    this.isModalOpen = true;
  }

  closeModal() {
    this.isModalOpen = false;
  }

  async saveInstance() {
    const instance = this.instanceDraft.trim();
    const error = instanceUrlError(instance);
    if (error) {
      this.instanceErrorKey = error;
      return;
    }
    await this.databaseService.insertInstance(instance);
    this.instanceDB = instance;
    this.isModalOpen = false;
    this.loginForm.patchValue({
      instance: this.instanceDB,
    });
  }
}
