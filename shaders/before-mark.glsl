precision highp float;
float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float vnoise(vec2 p){vec2 i=floor(p);vec2 f=fract(p);vec2 u=f*f*(3.0-2.0*f);return mix(mix(hash(i),hash(i+vec2(1.0,0.0)),u.x),mix(hash(i+vec2(0.0,1.0)),hash(i+vec2(1.0,1.0)),u.x),u.y);}
float fbm(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<5;i++){v+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return v;}
float fbm3(vec2 p){float v=0.0;float a=0.5;for(int i=0;i<3;i++){v+=a*vnoise(p);p=p*2.03+vec2(17.1,9.2);a*=0.5;}return v/0.875;}
float path(float u,float dir,float seed){float w=0.55*sin(u*10.5+seed)+0.3*sin(u*23.0+seed*2.1)+0.5*(vnoise(vec2(u*16.0,seed))-0.5);return dir*pow(max(u,0.0),1.7)+0.3*sin(3.14159*u)*w;}
float field(vec2 q,float t){return length(q*vec2(1.0,1.08))*6.5+1.5*fbm3(q*1.25+vec2(t*0.014,-t*0.009))-t*0.045;}
/**
 * @resolution
 */
uniform vec2 u_resolution;
/**
 * @time
 */
uniform float u_time;
/**
 * @label Paper light
 * @color
 * @default #E9E7E2
 */
uniform vec3 u_light;
/**
 * @label Paper shade
 * @color
 * @default #CBC8C0
 */
uniform vec3 u_shade;
/**
 * @label Ink disc
 * @color
 * @default #161615
 */
uniform vec3 u_ink;
/**
 * @label Target
 * @color
 * @default #4E7A5D
 */
uniform vec3 u_up;
/**
 * @label Floor
 * @color
 * @default #B5654A
 */
uniform vec3 u_down;
/**
 * @label Mark size
 * @range 0.12, 0.46
 * @default 0.3
 */
uniform float u_size;
/**
 * @label Contour rings
 * @range 0, 1
 * @default 1
 */
uniform float u_contours;
/**
 * @label Grain
 * @range 0, 0.2
 * @default 0.07
 */
uniform float u_grain;
/**
 * @label Loop offset (s)
 * @range 0, 12
 * @default 0
 */
uniform float u_offset;
/**
 * @label Speed
 * @range 0, 4
 * @default 1
 */
uniform float u_speed;

/**
 * @label Dark disc (dark theme)
 * @range 0, 1
 * @default 0
 */
uniform float u_dark;

void main(){
vec2 px=gl_FragCoord.xy;vec2 R=u_resolution;vec2 uv=px/R;float t=u_time*u_speed+u_offset;
float m=min(R.x,R.y);float ps=1.0/m;vec2 q=(px-0.5*R)/m;float rho=length(q);
float T=mod(t,12.0);
float r=u_size*(1.0+0.016*sin(6.2831853*t/12.0));
float rpx=r*m;
vec2 a=vec2(uv.x*R.x/R.y,uv.y);
float n=fbm(a*1.4+vec2(t*0.012,-t*0.008));
float g=clamp(0.5*uv.y+0.22*(1.0-uv.x)+0.45*n-0.08,0.0,1.0);
vec3 c=mix(u_shade,u_light,g);
float v=length((uv-0.5)*vec2(1.0,1.3));c*=1.0-0.08*smoothstep(0.3,0.95,v);
c=mix(c,u_up,0.06*smoothstep(0.55,1.0,uv.y));
c=mix(c,u_down,0.06*(1.0-smoothstep(0.0,0.45,uv.y)));
float out1=max(rho-r,0.0);
float F=field(q,t);float Fx=field(q+vec2(ps,0.0),t);float Fy=field(q+vec2(0.0,ps),t);
float gr=max(length(vec2(Fx-F,Fy-F)),1e-4);
float dc=abs(fract(F+0.5)-0.5)/gr;
float cfade=smoothstep(0.035,0.12,out1)*exp(-out1*1.6)*u_contours;
c=mix(c,u_ink,0.11*(1.0-smoothstep(0.35,1.1,dc))*cfade);
c*=1.0-0.06*exp(-out1/0.05)*step(r,rho);
float hw=clamp(rpx*0.008,0.5,1.3);
for(int k=0;k<2;k++){
float te=k==0?4.2:10.2;float age=mod(t-te,12.0);
vec3 rc=k==0?u_up:u_down;
float rr=r+0.012+age*0.055;
float al=(k==0?0.62:0.52)*exp(-age*0.62)*smoothstep(0.0,0.25,age);
float dr=abs(rho-rr)*m;
c=mix(c,rc,al*(1.0-smoothstep(hw-0.4,hw+0.7,dr)));
c=mix(c,rc,al*0.18*exp(-dr/(rpx*0.09)));
float a2=max(age-0.7,0.0);float rr2=r+0.012+a2*0.055;float al2=0.3*exp(-a2*0.62)*smoothstep(0.0,0.25,a2)*step(0.7,age);
c=mix(c,rc,al2*(1.0-smoothstep(hw-0.5,hw+0.6,abs(rho-rr2)*m)));
}
float de=(rho-r)*m;float disc=1.0-smoothstep(-0.7,0.7,de);
vec3 pc=mix(u_light,u_ink,u_dark);vec3 cin=mix(u_ink,mix(u_light,u_ink,0.10),u_dark)+0.035*(fbm3(q*4.0+vec2(t*0.02,0.0))-0.5);
float hY=0.30*r;float L=0.5*r;
float ageU=mod(t-4.2,12.0);float ageD=mod(t-10.2,12.0);
float fU=smoothstep(0.0,0.12,ageU)*exp(-ageU*1.1);float fD=smoothstep(0.0,0.12,ageD)*exp(-ageD*1.1);
cin=mix(cin,u_up,0.22*fU*exp(-abs(q.y-hY)*m/(rpx*0.18)));
cin=mix(cin,u_down,0.22*fD*exp(-abs(q.y+hY)*m/(rpx*0.18)));
vec3 lu=mix(mix(u_up,pc,0.30),pc,0.35*fU);
vec3 ld=mix(mix(u_down,pc,0.26),pc,0.35*fD);
float hwL=clamp(rpx*0.013,0.8,2.2);
float dx=max(abs(q.x)-L,0.0)*m;
float dU=length(vec2(dx,(q.y-hY)*m));float dD=length(vec2(dx,(q.y+hY)*m));
cin=mix(cin,lu,1.0-smoothstep(hwL-0.5,hwL+0.5,dU));
cin=mix(cin,ld,1.0-smoothstep(hwL-0.5,hwL+0.5,dD));
float idx=floor(T/6.0);float s=T-6.0*idx;float dir=idx<0.5?1.0:-1.0;float seed=idx<0.5?2.3:5.1;
float hd=clamp((s-0.4)/3.8,0.0,1.0);hd=hd*hd*(3.0-2.0*hd);
float vis=smoothstep(0.0,0.6,s)*(1.0-smoothstep(4.9,5.8,s));
float u=(q.x+L)/(2.0*L);float e=0.002;
float y=hY*path(u,dir,seed);
float sl=(path(u+e,dir,seed)-path(u-e,dir,seed))/(2.0*e)*hY/(2.0*L);
float dp=abs(q.y-y)*m/sqrt(1.0+sl*sl);
float hwP=clamp(rpx*0.009,0.65,1.4);
float seg=smoothstep(-0.01,0.0,u)*(1.0-smoothstep(hd-0.004,hd,u));
float tail=0.4+0.6*smoothstep(hd-0.55,hd,u);
cin=mix(cin,pc,0.92*(1.0-smoothstep(hwP-0.5,hwP+0.6,dp))*seg*tail*vis);
vec2 hp=vec2(-L+2.0*L*hd,hY*path(hd,dir,seed));float dd=length(q-hp)*m;
float hr=hwP*2.3+0.4;
vec3 hc=mix(pc,dir>0.0?lu:ld,0.5*(fU+fD));
cin=mix(cin,hc,0.16*exp(-dd/(hr*2.2))*vis*step(0.001,hd));
cin=mix(cin,pc,(1.0-smoothstep(hr-0.6,hr+0.6,dd))*vis*step(0.001,hd));
c=mix(c,cin,disc);
c=mix(c,u_ink,u_dark*0.14*(1.0-smoothstep(0.0,1.2,abs(de))));
c+=(hash(px)-0.5)*u_grain+(hash(px*0.5+3.7)-0.5)*u_grain*0.4;
gl_FragColor=vec4(c,1.0);
}