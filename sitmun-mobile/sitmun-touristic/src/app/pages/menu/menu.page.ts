import { Component, ChangeDetectionStrategy, untracked } from "@angular/core";
import { ActivatedRoute, Router } from "@angular/router";

import { LoadingController } from "@ionic/angular";

import {
  AuthorizationService,
  Node,
} from "@app/services/authorization.service";
import { DatabaseService } from "@app/services/database.service";
import { LanguageService } from "@app/services/language.service";
import { RoutingService } from "@app/services/routing.service";
import { constants } from "@environments/constants";

@Component({
  selector: "app-menu",
  templateUrl: "./menu.page.html",
  styleUrls: ["./menu.page.scss"],
  changeDetection: ChangeDetectionStrategy.Eager,
  standalone: false,
})
export class MenuPage {
  selectedLanguage: string | null = null;
  languageOptions: any[] = [];
  rootNode: Node | any = {};
  nodes: Node[] = [];
  imgLogo: string = "";

  constructor(
    private router: Router,
    private route: ActivatedRoute,
    private authorizationService: AuthorizationService,
    private routingService: RoutingService,
    private languageService: LanguageService,
    private databaseService: DatabaseService,
    private loadingCtrl: LoadingController,
  ) {
    this.route.queryParams.subscribe(() => {
      const navigation = untracked(this.router.currentNavigation);
      if (navigation) {
        const tempState = navigation.extras.state;
        if (tempState && tempState["rootNode"] && tempState["nodes"]) {
          this.rootNode = tempState["rootNode"];
          this.nodes = tempState["nodes"];
        }
      }
    });
  }

  ionViewWillEnter() {
    this.selectedLanguage = this.languageService.getLanguage();
    this.languageOptions = this.languageService.getLanguageOptions();

    this.databaseService.getProfileData("trees").then((data) => {
      const trees: any[] = JSON.parse(data[0].json);
      const touristicTree = trees.find(
        (t) => t.type === constants.codeValue.treeType.touristicTree,
      );
      this.imgLogo = touristicTree.image;
    });
  }

  refreshPage() {
    this.authorizationService.getProfile().then((profile) => {
      this.databaseService.addProfile(profile);
      const data = this.authorizationService.getPagesByProfile(
        profile,
        this.rootNode.id,
      );
      this.rootNode = data.rootNode;
      this.nodes = data.nodes;
      this.hideLoading();
    });
  }

  exit() {
    this.router.navigate(["/"]);
  }

  async startPage() {
    const data = await this.authorizationService.getPagesNodesBD();
    this.routingService.redirect(data);
  }

  async nextPage(idNode: string | undefined) {
    if (idNode) {
      const data = await this.authorizationService.getPagesNodesBD(idNode);
      this.routingService.redirect(data);
    }
  }

  backPage() {
    this.routingService.navigateBack();
  }

  setLanguage(langCode: string) {
    this.showLoading();
    this.selectedLanguage = langCode;
    this.languageService.setLanguage(langCode);
    this.refreshPage();
  }

  async showLoading() {
    const loading = await this.loadingCtrl.create({});

    loading.present();
  }

  hideLoading() {
    this.loadingCtrl.dismiss();
  }
}
