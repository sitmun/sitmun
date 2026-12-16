import { Component, ChangeDetectionStrategy } from "@angular/core";
import { Router } from "@angular/router";

import { LoadingController } from "@ionic/angular";

import {
  AuthorizationService,
  Node,
} from "@app/services/authorization.service";
import { DatabaseService } from "@app/services/database.service";
import { LanguageService } from "@app/services/language.service";
import { RequestService } from "@app/services/request.service";
import { RoutingService } from "@app/services/routing.service";

@Component({
  selector: "app-routes",
  templateUrl: "./routes.page.html",
  styleUrls: ["./routes.page.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class RoutesPage {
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
    console.log(this.elements);
    await this.setFavorites();
    this.loaded = true;
  }

  async setFavorites() {
    console.log("Comprobando favoritos");
    const favorites = await this.getFavorites();
    const idCat = Number(this.rootNode.id.split("/")[1]);
    const idNode = Number(this.taskNode.id.split("/")[1]);
    const idTask = Number(this.task.id.split("/")[1]);
    for (const e of this.elements) {
      e["isFav"] =
        favorites.findIndex(
          (fav) =>
            fav.id_node === idNode &&
            fav.id_task === idTask &&
            fav.id_category === idCat &&
            fav.id_element === e.id,
        ) >= 0;
    }
    console.log("Favoritos comprobados");
  }

  async getFavorites() {
    const idCat = Number(this.rootNode.id.split("/")[1]);
    const favorites = await this.databaseService.getFavorites(idCat);
    return favorites;
  }

  toggleFavorite(event: any, elem: any) {
    const btn = event.target;
    const favorite = {
      id_node: Number(this.taskNode.id.split("/")[1]),
      id_task: Number(this.task.id.split("/")[1]),
      id_element: elem.id,
      id_category: Number(this.rootNode.id.split("/")[1]),
      element: JSON.stringify(elem),
    };
    if (btn.classList.contains("active")) {
      btn.classList.remove("active");
      this.databaseService.removeFavorite(favorite);
    } else {
      const category = {
        id: Number(this.rootNode.id.split("/")[1]),
        image: this.rootNode.image,
        name: this.rootNode.title,
      };
      btn.classList.add("active");
      this.databaseService.addFavorite(category, favorite);
    }
    console.log(elem);
  }

  async locateElement(elem: any) {
    console.log(elem.geom);
    const mapData = {
      features: [elem],
      activeLayer: this.taskNode.resource || "*",
    };
    //this.routingService.navigate('map', mapData);
    const data = await this.authorizationService.getPagesMapNode();
    this.routingService.redirect(data, mapData);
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

  isValidHref(href: string): boolean {
    if (!href) {
      return false;
    }
    return (
      href.startsWith("tel:") ||
      href.startsWith("mailto:") ||
      href.startsWith("http://") ||
      href.startsWith("https://")
    );
  }

  getDifficultyValue(difficulty: string): string {
    switch (difficulty) {
      case "No apte":
        return "0";
      case "Baixa":
      case "Fàcil":
        return "1";
      case "Mitjana":
      case "Mitjà":
        return "2";
      case "Alta":
      case "Difícil":
        return "3";
      default:
        return "-1";
    }
  }

  openExtraInfo(elem: any, key: string, keyLabel: string) {
    if (this.taskNode.children) {
      this.nextPage(this.taskNode.id, elem);
    } else if (elem[key]) {
      this.openExtraInfoModal(elem[keyLabel], elem[key]);
    }
  }

  openExtraInfoModal(title: string, content: string) {
    this.currentExtraInfo.title = title;
    this.currentExtraInfo.content = content;
    this.isModalOpen = true;
  }

  closeExtraInfoModal() {
    this.isModalOpen = false;
  }

  closeModalImg() {
    this.isModalOpenImg = false;
  }

  openModalImg(event: Event, image: string | undefined) {
    event.stopPropagation();
    this.imageModal = image || "";
    this.isModalOpenImg = true;
  }

  openLink(link: string) {
    window.open(link, "_system");
  }
}
