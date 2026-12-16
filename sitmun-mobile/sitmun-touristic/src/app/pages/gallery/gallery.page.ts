import { Component, ChangeDetectionStrategy } from "@angular/core";
import { Router } from "@angular/router";

import { LoadingController } from "@ionic/angular";

import { AuthorizationService } from "@app/services/authorization.service";
import { DatabaseService } from "@app/services/database.service";
import { LanguageService } from "@app/services/language.service";
import { RequestService } from "@app/services/request.service";
import { RoutingService } from "@app/services/routing.service";

@Component({
  selector: "app-gallery",
  templateUrl: "./gallery.page.html",
  styleUrls: ["./gallery.page.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class GalleryPage {
  selectedLanguage: string | null = null;
  languageOptions: any[] = [];
  rootNode: Node | any = {};
  taskNode: Node | any = {};
  parentData: any = {};
  task: any = {};
  elements: any[] = [];
  isModalOpen = false;
  isModalOpenImg = false;
  currentExtraInfo = { title: "", content: "" };
  imageModal: string = "";
  loaded = false;
  arraySkeleton: any[] = new Array(3);

  constructor(
    private router: Router,
    private authorizationService: AuthorizationService,
    private routingService: RoutingService,
    private languageService: LanguageService,
    private requestService: RequestService,
    private databaseService: DatabaseService,
    private loadingCtrl: LoadingController,
  ) {}

  ionViewWillEnter() {
    this.loaded = false;
    this.selectedLanguage = this.languageService.getLanguage();
    this.languageOptions = this.languageService.getLanguageOptions();
    this.getParams();
    this.getData();
  }

  getParams() {
    const navigation = window.history;
    if (navigation) {
      const tempState = navigation.state;
      if (tempState) {
        this.rootNode = tempState["rootNode"];
        this.taskNode = tempState["taskNodes"][0];
        this.task = tempState["tasks"][0];
        if (tempState["parentData"]) {
          this.parentData = tempState["parentData"];
        }
      }
    }
  }

  async getData() {
    console.log("Obteniendo elementos");
    const results = await this.requestService.templateRequest(
      this.task,
      this.taskNode.mapping,
      this.parentData,
    );
    this.elements = results;
    console.log("Elementos obtenidos");
    this.loaded = true;
  }

  exit() {
    this.router.navigate(["/"]);
  }

  async startPage() {
    const data = await this.authorizationService.getPagesNodesBD();
    this.routingService.redirect(data);
  }

  async nextPage(idNode: string, parentData: any = {}) {
    if (idNode) {
      const data = await this.authorizationService.getPagesNodesBD(idNode);
      this.routingService.redirect(data, parentData);
    }
  }

  backPage() {
    this.routingService.navigateBack();
  }

  async setLanguage(langCode: string) {
    this.showLoading();
    this.selectedLanguage = langCode;
    this.languageService.setLanguage(langCode);
    await this.getData();
    this.refreshProfile();
  }

  refreshProfile() {
    this.authorizationService.getProfile().then((profile) => {
      this.databaseService.addProfile(profile);
      const data = this.authorizationService.getPagesByProfile(
        profile,
        this.rootNode.id,
      );
      this.rootNode = data.rootNode;
      this.hideLoading();
    });
  }

  async showLoading() {
    const loading = await this.loadingCtrl.create({});

    loading.present();
  }

  hideLoading() {
    this.loadingCtrl.dismiss();
  }

  closeModalImg() {
    this.isModalOpenImg = false;
  }

  openModalImg(event: Event, image: string | undefined) {
    event.stopPropagation();
    this.imageModal = image || "";
    this.isModalOpenImg = true;
  }
}
